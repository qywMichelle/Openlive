"""Shared data contracts independent of transport and model providers."""

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class ChatMessage:
    """A viewer's text message, preserving the original display name and text."""

    author: str
    text: str

    def __post_init__(self) -> None:
        for field, value in (("author", self.author), ("text", self.text)):
            if not isinstance(value, str):
                raise TypeError(f"{field} must be a string")
            if not value.strip():
                raise ValueError(f"{field} must not be blank")
