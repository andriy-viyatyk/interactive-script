from dataclasses import dataclass
from typing import Any, Mapping

from ..command import ViewMessage


@dataclass
class PingCommand(ViewMessage):
    data: Any = None

    def init(self, data: Mapping[str, Any]):
        super().init(data)
        self.data = data.get("data")


def ping() -> PingCommand:
    return PingCommand(command="ping")
