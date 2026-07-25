from typing import BinaryIO
from app.core.exceptions import AIException
from app.core.config import settings


class FileIntegrityValidator:
    """
    Validates file integrity before parsing.
    """

    @staticmethod
    def validate(file_stream: BinaryIO, file_name: str, size: int = 0) -> None:
        if size > (settings.MAX_FILE_SIZE_MB * 1024 * 1024):
            raise AIException(
                f"File '{file_name}' exceeds maximum upload size.", status_code=413
            )

        file_stream.seek(0, 2)  # Go to end
        actual_size = file_stream.tell()
        file_stream.seek(0)  # Reset to beginning

        if actual_size == 0:
            raise AIException(f"File '{file_name}' is empty.", status_code=422)
