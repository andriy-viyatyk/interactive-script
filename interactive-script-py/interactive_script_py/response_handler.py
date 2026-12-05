import asyncio
import io
import sys
import threading
from typing import Callable, Dict, TypeVar
from .utils import message_from_string, message_to_string
from .command import ViewMessage

MessageT = TypeVar('MessageT', bound=ViewMessage)

class ResponseHandler:
    def __init__(self):
        self.command_map: Dict[str, tuple[asyncio.AbstractEventLoop, asyncio.Future] | Callable[[ViewMessage], None]] = {}
        self.lock = threading.Lock()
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
            elif callable(entry):  # it's a subscriber callback
                entry(message)

        except Exception as e:
            print("Failed to process line:", e)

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
    
    def subscribe(self, message: MessageT, update: Callable[[ViewMessage], None]):
        message.isEvent = True  # mark as event subscription

        with self.lock:
            if self.stdin_closed:
                raise EOFError("Interactive Script stdin closed")
            self.command_map[message.commandId] = update

        send(message)

        def unsubscribe():
            with self.lock:
                self.command_map.pop(message.commandId, None)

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
    print(message_to_string(message), flush=True)
    return message
