import logging


def setup_logging():
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] [%(name)s] %(message)s",
        handlers=[logging.StreamHandler()],
    )
    # Silence third-party noisy loggers
    logging.getLogger("httpx").setLevel(logging.WARNING)


def get_logger(name: str):
    return logging.getLogger(name)
