import asyncio
from dataclasses import dataclass
from importlib import metadata
import io
import sys
import threading
from typing import Callable, Dict, Optional, TypeVar, Union
from .commands.console import unsubscribeError, unsubscribeLog
from .utils import message_from_string, message_to_string
from .command import HelloCommand, HelloData, PROTOCOL_VERSION, ViewMessage

MessageT = TypeVar('MessageT', bound=ViewMessage)


@dataclass
class _SubscriptionEntry:
    callback: Callable[[ViewMessage], None]
    command_id: str
    stream: Optional[str]
    active: bool = True


wire_lock = threading.Lock()
_REAL_STDOUT = sys.stdout
_REAL_STDERR = sys.stderr
_guard_state = threading.local()
hello_sent = False
library_version = None


def _distribution_version() -> str:
    try:
        return metadata.version("interactive-script-py")
    except metadata.PackageNotFoundError:
        return "unknown"


def _raw_print(message: ViewMessage) -> None:
    _REAL_STDOUT.write(message_to_string(message) + "\n")
    _REAL_STDOUT.flush()


class _GuardedStream:
    def __init__(self, original, command: str):
        self._original = original
        self._command = command

    def write(self, text):
        state = getattr(_guard_state, "buffers", None)
        if state is None:
            return self._original.write(text)
        value = str(text)
        buffer = state.get(self._command, "") + value
        lines = buffer.splitlines(keepends=True)
        state[self._command] = ""
        if lines and not lines[-1].endswith(("\n", "\r")):
            state[self._command] = lines.pop()
        for line in lines:
            content = line.rstrip("\r\n")
            send(_console_log(content) if self._command == "log.log" else _console_error(content))
        return len(value)

    def flush(self):
        state = getattr(_guard_state, "buffers", None)
        if state is None:
            return self._original.flush()
        self._flush_pending(state)

    def _flush_pending(self, state):
        pending = state.get(self._command, "")
        if pending:
            state[self._command] = ""
            send(_console_log(pending) if self._command == "log.log" else _console_error(pending))

    def __getattr__(self, name):
        return getattr(self._original, name)


def _console_log(text: str) -> ViewMessage:
    from .commands.log import log
    return log.log(text)


def _console_error(text: str) -> ViewMessage:
    from .commands.log import log
    return log.error(text)


def _guard_callback(callback: Callable[[ViewMessage], None], message: ViewMessage) -> None:
    previous = getattr(_guard_state, "buffers", None)
    buffers = {"log.log": "", "log.error": ""}
    _guard_state.buffers = buffers
    try:
        callback(message)
    finally:
        try:
            _GuardedStream._flush_pending(_GuardedStream(sys.stdout, "log.log"), buffers)
            _GuardedStream._flush_pending(_GuardedStream(sys.stderr, "log.error"), buffers)
        finally:
            if previous is None:
                del _guard_state.buffers
            else:
                _guard_state.buffers = previous


_stream_guards_installed = False


def _install_stream_guards() -> None:
    """Route sys.stdout/sys.stderr through _GuardedStream, once, when the first console subscription is made.

    Outside a console callback the proxies write straight to the original streams; scripts that never subscribe to
    the console keep their original stream objects.
    """
    global _stream_guards_installed
    if _stream_guards_installed:
        return
    _stream_guards_installed = True
    sys.stdout = _GuardedStream(_REAL_STDOUT, "log.log")
    sys.stderr = _GuardedStream(_REAL_STDERR, "log.error")

class ResponseHandler:
    def __init__(self):
        self.command_map: Dict[str, Union[tuple[asyncio.AbstractEventLoop, asyncio.Future], _SubscriptionEntry]] = {}
        self.lock = threading.Lock()
        self.subscription_lock = threading.RLock()
        self.console_subscriptions: Dict[str, _SubscriptionEntry] = {}
        self.stdin_closed = False
        self.reader_thread = threading.Thread(target=self._read_stdin_thread, daemon=True)
        self.reader_thread.start()

    def _read_stdin_thread(self):
        try:
            for line in sys.stdin:
                decoded = line.strip()
                self._handle_line(decoded)
        finally:
            with self.lock:
                self.stdin_closed = True
                entries = list(self.command_map.values())
                self.command_map.clear()
            for entry in entries:
                if isinstance(entry, tuple):
                    loop, future = entry
                    try:
                        loop.call_soon_threadsafe(self._fail_if_pending, future)
                    except RuntimeError:
                        pass

    @staticmethod
    def _fail_if_pending(future):
        if not future.done():
            future.set_exception(EOFError("Interactive Script stdin closed"))

    @staticmethod
    def _set_result_if_pending(future, message):
        if not future.done():
            future.set_result(message)

    def _handle_line(self, decoded: str):
        try:
            message = message_from_string(decoded)
            if not message:
                return

            command_id = message.commandId
            if not command_id:
                return

            with self.lock:
                entry = self.command_map.get(command_id, None)
                if isinstance(entry, tuple):
                    self.command_map.pop(command_id, None)

            if isinstance(entry, tuple):  # it's a one-time Future response
                loop, future = entry
                try:
                    loop.call_soon_threadsafe(self._set_result_if_pending, future, message)
                except RuntimeError:
                    pass
            elif isinstance(entry, _SubscriptionEntry) and entry.active:
                if entry.stream is not None:
                    _guard_callback(entry.callback, message)
                else:
                    entry.callback(message)

        except Exception as e:
            try:
                send(_console_error("Failed to process line: " + str(e)))
            except Exception:
                _REAL_STDERR.write("Failed to process line: " + str(e) + "\n")
                _REAL_STDERR.flush()

    async def send(self, message: MessageT) -> MessageT:
        loop = asyncio.get_running_loop()
        future = loop.create_future()

        with self.lock:
            if self.stdin_closed:
                raise EOFError("Interactive Script stdin closed")
            self.command_map[message.commandId] = (loop, future)

        try:
            send(message)
            return await future
        finally:
            with self.lock:
                if self.command_map.get(message.commandId) == (loop, future):
                    self.command_map.pop(message.commandId, None)
    
    def subscribe(self, message: MessageT, update: Callable[[ViewMessage], None], stream: Optional[str] = None):
        message.isEvent = True  # mark as event subscription
        if stream:
            _install_stream_guards()
        with self.subscription_lock:
            with self.lock:
                if self.stdin_closed:
                    raise EOFError("Interactive Script stdin closed")
                previous = self.console_subscriptions.get(stream) if stream else None
                if previous:
                    previous.active = False
                    if self.command_map.get(previous.command_id) is previous:
                        self.command_map.pop(previous.command_id, None)
                entry = _SubscriptionEntry(update, message.commandId, stream)
                self.command_map[message.commandId] = entry
                if stream:
                    self.console_subscriptions[stream] = entry
            if previous:
                send(unsubscribeLog(previous.command_id) if stream == "log" else unsubscribeError(previous.command_id))
            send(message)

        def unsubscribe():
            with self.subscription_lock:
                with self.lock:
                    if not entry.active:
                        return
                    entry.active = False
                    if self.command_map.get(message.commandId) is entry:
                        self.command_map.pop(message.commandId, None)
                    if stream and self.console_subscriptions.get(stream) is entry:
                        self.console_subscriptions.pop(stream, None)
                if stream:
                    send(unsubscribeLog(message.commandId) if stream == "log" else unsubscribeError(message.commandId))

        return unsubscribe

for stream in (sys.stdout, sys.stdin):
    reconfigure = getattr(stream, "reconfigure", None)
    if callable(reconfigure):
        try:
            reconfigure(encoding="utf-8")
        except (ValueError, io.UnsupportedOperation):
            pass

response_handler = ResponseHandler()

def send(message: MessageT) -> MessageT:
    global hello_sent, library_version
    with wire_lock:
        if not hello_sent:
            hello_sent = True
            if library_version is None:
                library_version = _distribution_version()
            hello = HelloCommand(data=HelloData(PROTOCOL_VERSION, "python", library_version))
            _raw_print(hello)
        _raw_print(message)
    return message
