.PHONY: setup lint format format-check test check

setup:
	uv sync --locked

lint:
	uv run --locked ruff check .

format:
	uv run --locked ruff format .

format-check:
	uv run --locked ruff format --check .

test:
	uv run --locked pytest -q

check: lint format-check test
