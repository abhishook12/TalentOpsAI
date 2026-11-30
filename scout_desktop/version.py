"""
version.py — Single Source of Truth for TalentOps Scout Desktop Versioning.
"""

__version__ = "2.14.7"
VERSION_INFO = tuple(map(int, __version__.split(".")))
EXTRACTOR_VERSION = "5.1.2"
RELEASE_CHANNEL = "stable"
BUILD_DATE = "2026-11-19"
APP_DISPLAY_NAME = f"TalentOps Scout v{__version__}"
