"""Upload validation: magic bytes, PDF safety, page/size limits, and image dimension checks."""

from __future__ import annotations

import hashlib
import io
import re
import struct
from dataclasses import dataclass

from pypdf import PdfReader

from app.config import settings

ALLOWED_MIME_TYPES = frozenset({"application/pdf", "image/jpeg", "image/png", "image/webp"})
MAX_IMAGE_PIXELS = 40_000_000  # 40 MP bomb guard
_UNSAFE_PDF_TOKENS = (b"/JavaScript", b"/JS", b"/EmbeddedFile", b"/Launch")


class UploadValidationError(Exception):
    """Raised when an uploaded file fails security or format validation."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class ValidatedUpload:
    mime: str
    sha256: str
    pages: int
    dimensions: list[tuple[int, int]]


def detect_magic_mime(data: bytes) -> str | None:
    """Identify MIME type strictly from file magic bytes."""
    if data.startswith(b"%PDF-"):
        return "application/pdf"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def _png_dimensions(data: bytes) -> tuple[int, int]:
    if len(data) < 24 or data[12:16] != b"IHDR":
        raise UploadValidationError("INVALID_IMAGE", "The PNG file appears damaged.")
    w, h = struct.unpack(">II", data[16:24])
    return int(w), int(h)


def _jpeg_dimensions(data: bytes) -> tuple[int, int]:
    idx = 2
    while idx + 4 < len(data):
        if data[idx] != 0xFF:
            break
        marker = data[idx + 1]
        if marker in (0xD8, 0xD9):
            idx += 2
            continue
        seg_len = struct.unpack(">H", data[idx + 2 : idx + 4])[0]
        if marker in (0xC0, 0xC1, 0xC2) and idx + 9 <= len(data):
            h, w = struct.unpack(">HH", data[idx + 5 : idx + 9])
            return int(w), int(h)
        idx += 2 + seg_len
    return (1000, 1400)


def _webp_dimensions(data: bytes) -> tuple[int, int]:
    if len(data) >= 30 and data[12:16] == b"VP8X":
        w = 1 + int.from_bytes(data[24:27], "little")
        h = 1 + int.from_bytes(data[27:30], "little")
        return w, h
    return (1000, 1400)


def _validate_pdf(data: bytes, max_pages: int) -> tuple[int, list[tuple[int, int]]]:
    for token in _UNSAFE_PDF_TOKENS:
        if re.search(re.escape(token) + rb"\b", data):
            raise UploadValidationError(
                "PDF_UNSAFE_CONTENT",
                "This PDF contains active scripts or embedded files and was rejected for safety.",
            )
    try:
        reader = PdfReader(io.BytesIO(data), strict=False)
    except Exception as exc:
        raise UploadValidationError(
            "PDF_CORRUPT",
            "This PDF could not be opened. Try exporting a fresh copy or enter details manually.",
        ) from exc

    if reader.is_encrypted:
        raise UploadValidationError(
            "PDF_ENCRYPTED",
            "This PDF is password-protected. Please upload an unlocked copy.",
        )

    pages = len(reader.pages)
    if pages == 0:
        raise UploadValidationError("PDF_EMPTY", "This PDF has no readable pages.")
    if pages > max_pages:
        raise UploadValidationError(
            "PDF_PAGE_LIMIT",
            f"This PDF has {pages} pages, exceeding the limit of {max_pages} pages.",
        )

    dims: list[tuple[int, int]] = []
    for page in reader.pages:
        box = page.mediabox
        dims.append((max(1, int(float(box.width))), max(1, int(float(box.height)))))
    return pages, dims


def validate_upload_bytes(
    data: bytes,
    declared_mime: str,
    max_file_mb: int | None = None,
    max_pages: int | None = None,
) -> ValidatedUpload:
    """Validate uploaded bytes against size, magic-bytes, PDF safety, and bomb limits."""
    max_mb = max_file_mb if max_file_mb is not None else settings.MAX_FILE_MB
    page_cap = max_pages if max_pages is not None else settings.MAX_PAGES_PER_DOC

    if not data:
        raise UploadValidationError("EMPTY_FILE", "The uploaded file is empty.")
    if len(data) > max_mb * 1024 * 1024:
        raise UploadValidationError("FILE_TOO_LARGE", f"File exceeds the {max_mb} MB size limit.")

    if declared_mime not in ALLOWED_MIME_TYPES:
        raise UploadValidationError("UNSUPPORTED_TYPE", "Only PDF, JPG, PNG, and WebP files are allowed.")

    detected = detect_magic_mime(data)
    if detected is None or detected != declared_mime:
        raise UploadValidationError(
            "MAGIC_BYTES_MISMATCH",
            "The file contents do not match the declared file type.",
        )

    digest = hashlib.sha256(data).hexdigest()
    if detected == "application/pdf":
        pages, dims = _validate_pdf(data, page_cap)
        return ValidatedUpload(mime=detected, sha256=digest, pages=pages, dimensions=dims)

    if detected == "image/png":
        w, h = _png_dimensions(data)
    elif detected == "image/jpeg":
        w, h = _jpeg_dimensions(data)
    else:
        w, h = _webp_dimensions(data)

    if w <= 0 or h <= 0 or w * h > MAX_IMAGE_PIXELS:
        raise UploadValidationError("IMAGE_TOO_LARGE", "Image dimensions exceed safe processing limits.")
    return ValidatedUpload(mime=detected, sha256=digest, pages=1, dimensions=[(w, h)])
