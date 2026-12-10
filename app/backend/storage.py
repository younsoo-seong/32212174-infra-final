import hashlib
import mimetypes
import os
import uuid

from botocore.exceptions import BotoCoreError, ClientError
from flask import Response, send_from_directory
from werkzeug.utils import secure_filename

from config import ALLOWED_EXTENSIONS, MAX_RECEIPT_BYTES, S3_BUCKET, UPLOAD_DIR, s3_enabled
from errors import AppError, NotFoundError, PayloadTooLargeError, ValidationError
from extensions import get_s3_client


def has_valid_magic_bytes(ext: str, data: bytes) -> bool:
    """Verify actual file header bytes match the claimed extension."""
    if ext == "png":
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    if ext in {"jpg", "jpeg"}:
        return data.startswith(b"\xff\xd8\xff")
    if ext == "webp":
        return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    if ext == "pdf":
        return data.startswith(b"%PDF-")
    return False


def store_receipt_file(file_storage) -> tuple[str, str]:
    """Validate extension/magic bytes/size, store in S3 or UPLOAD_DIR, return (filename, sha256)."""
    original_name = secure_filename(file_storage.filename or "")
    if "." not in original_name:
        raise ValidationError("Receipt file must have a valid extension")

    ext = original_name.rsplit(".", 1)[1].lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValidationError("Unsupported receipt file extension")

    data = file_storage.stream.read(MAX_RECEIPT_BYTES + 1)
    if len(data) == 0:
        raise ValidationError("Receipt file is empty")
    if len(data) > MAX_RECEIPT_BYTES:
        raise PayloadTooLargeError("Receipt file exceeds 5MB limit")
    if not has_valid_magic_bytes(ext, data):
        raise ValidationError("Receipt file content does not match its extension")

    sha256_hex = hashlib.sha256(data).hexdigest()
    stored_filename = f"{uuid.uuid4().hex}.{ext}"

    try:
        if s3_enabled():
            content_type, _ = mimetypes.guess_type(stored_filename)
            get_s3_client().put_object(
                Bucket=S3_BUCKET,
                Key=stored_filename,
                Body=data,
                ContentType=content_type or "application/octet-stream",
            )
        else:
            os.makedirs(UPLOAD_DIR, exist_ok=True)
            dest_path = os.path.join(UPLOAD_DIR, stored_filename)
            with open(dest_path, "wb") as f:
                f.write(data)
    except (BotoCoreError, ClientError, OSError) as exc:
        raise AppError(f"Failed to store receipt: {type(exc).__name__}", 500) from exc

    return stored_filename, sha256_hex


def cleanup_receipt_file(filename: str | None) -> None:
    """Best-effort cleanup of local or S3 receipt object."""
    if not filename:
        return
    if s3_enabled():
        try:
            get_s3_client().delete_object(Bucket=S3_BUCKET, Key=filename)
        except (BotoCoreError, ClientError):
            pass
    else:
        target = os.path.realpath(os.path.join(UPLOAD_DIR, filename))
        base_dir = os.path.realpath(UPLOAD_DIR)
        if os.path.commonpath([base_dir, target]) == base_dir and os.path.exists(target):
            try:
                os.remove(target)
            except OSError:
                pass


def validate_safe_receipt_name(filename: str) -> str:
    safe_name = secure_filename(filename)
    if not safe_name or safe_name != filename or "/" in filename or "\\" in filename or ".." in filename:
        raise ValidationError("Invalid receipt filename")

    ext = safe_name.rsplit(".", 1)[-1].lower() if "." in safe_name else ""
    if ext not in ALLOWED_EXTENSIONS:
        raise ValidationError("Unsupported receipt type")
    return safe_name


def serve_receipt_file(safe_name: str) -> Response:
    """Stream receipt object from S3 or local UPLOAD_DIR safely."""
    if s3_enabled():
        try:
            obj = get_s3_client().get_object(Bucket=S3_BUCKET, Key=safe_name)
            body = obj["Body"].read()
            content_type = obj.get("ContentType") or mimetypes.guess_type(safe_name)[0] or "application/octet-stream"
            resp = Response(body, status=200, mimetype=content_type)
            resp.headers["X-Content-Type-Options"] = "nosniff"
            return resp
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "")
            if code in {"NoSuchKey", "404"}:
                raise NotFoundError("Receipt not found") from exc
            raise AppError("Failed to fetch receipt", 500) from exc

    base_dir = os.path.realpath(UPLOAD_DIR)
    target_path = os.path.realpath(os.path.join(base_dir, safe_name))
    if os.path.commonpath([base_dir, target_path]) != base_dir:
        raise ValidationError("Invalid receipt path")
    if not os.path.isfile(target_path):
        raise NotFoundError("Receipt not found")

    resp = send_from_directory(base_dir, safe_name)
    resp.headers["X-Content-Type-Options"] = "nosniff"
    return resp
