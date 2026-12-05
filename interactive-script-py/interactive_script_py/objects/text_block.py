from typing import Any, Optional, Union

from ..command import UiText
from ..commands.output_text import TextCommand, TextData, TextDataParam, text_block
from ..response_handler import send


class TextBlock:
    """Mutable output.text command wrapper. The original command is in raw_command.

    Common command attributes are forwarded for compatibility, but this wrapper
    is not an instance of TextCommand.
    """

    def __init__(self, command: TextCommand):
        self.raw_command = command

    @property
    def text(self) -> str:
        return self.raw_command.data.text

    @text.setter
    def text(self, value: str) -> None:
        self.raw_command.data.text = value
        send(self.raw_command)

    @property
    def title(self) -> Optional[UiText]:
        return self.raw_command.data.title

    @title.setter
    def title(self, value: Optional[UiText]) -> None:
        self.raw_command.data.title = value
        send(self.raw_command)

    @property
    def command(self) -> str:
        return self.raw_command.command

    @command.setter
    def command(self, value: str) -> None:
        self.raw_command.command = value

    @property
    def commandId(self) -> str:
        return self.raw_command.commandId

    @commandId.setter
    def commandId(self, value: str) -> None:
        self.raw_command.commandId = value

    @property
    def isEvent(self) -> Optional[bool]:
        return self.raw_command.isEvent

    @isEvent.setter
    def isEvent(self, value: Optional[bool]) -> None:
        self.raw_command.isEvent = value

    @property
    def data(self) -> TextData:
        return self.raw_command.data

    @data.setter
    def data(self, value: TextData) -> None:
        self.raw_command.data = value

    def to_json(self) -> str:
        return self.raw_command.to_json()

    def init(self, data: Any) -> None:
        self.raw_command.init(data)


def create_text_block(params: Union[str, TextDataParam]) -> TextBlock:
    command = text_block(params)
    send(command)
    return TextBlock(command)
