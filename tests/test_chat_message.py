import json
from dataclasses import FrozenInstanceError, asdict

import pytest

from openlive.contracts import ChatMessage


def test_json_round_trip_preserves_wire_fields_and_unicode():
    message = ChatMessage(author="小林", text="  你好 👋  ")
    payload = json.loads(json.dumps(asdict(message)))
    assert payload == {"author": "小林", "text": "  你好 👋  "}
    assert ChatMessage(**payload) == message


@pytest.mark.parametrize("field", ["author", "text"])
@pytest.mark.parametrize(
    ("value", "error"), [("", ValueError), (" \t\n", ValueError), (None, TypeError), (1, TypeError)]
)
def test_invalid_field_is_rejected(field, value, error):
    payload = {"author": "Sam", "text": "Hello", field: value}
    with pytest.raises(error, match=field):
        ChatMessage(**payload)


def test_cannot_change_text_after_dispatch():
    message = ChatMessage(author="Sam", text="Hello")
    with pytest.raises(FrozenInstanceError):
        message.text = "Changed"
