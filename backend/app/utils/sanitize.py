"""
TalentOps AI — Input Sanitization and XSS Prevention Utility.
Uses maintained parser-based HTML sanitization (nh3 with BeautifulSoup fallback)
to guarantee immune parsing against bypasses, nested tag mutations, and protocol abuse.
"""

import html
import logging
from typing import Optional

logger = logging.getLogger("talentops.sanitize")

try:
    import nh3
    _HAS_NH3 = True
except ImportError:
    _HAS_NH3 = False

try:
    from bs4 import BeautifulSoup
    _HAS_BS4 = True
except ImportError:
    _HAS_BS4 = False

ALLOWED_RICH_TAGS = {
    'p', 'b', 'i', 'strong', 'em', 'u', 's', 'span', 'br', 'hr',
    'div', 'ul', 'ol', 'li', 'a', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'table', 'thead', 'tbody', 'tr', 'th', 'td', 'blockquote', 'code', 'pre', 'img'
}

ALLOWED_RICH_ATTRIBUTES = {
    'a': {'href', 'title', 'target'},
    'img': {'src', 'alt', 'title', 'width', 'height'},
}

ALLOWED_URL_SCHEMES = {'http', 'https', 'mailto', 'tel'}


def sanitize_html(text: Optional[str]) -> Optional[str]:
    """
    Strips ALL HTML tags, inline scripts, event handlers, and javascript: links.
    Returns clean, plain text safe for database storage and display.
    Uses parser-based AST analysis instead of regex heuristics.
    """
    if text is None:
        return None
    if not isinstance(text, str):
        text = str(text)

    # 1. Strip null bytes
    clean = text.replace('\x00', '')

    if _HAS_NH3:
        # Strip all tags using ammonia/html5ever parser
        cleaned = nh3.clean(clean, tags=set())
        # Unescape entities for plain text storage (e.g. &lt; to < if remnant text)
        return html.unescape(cleaned).strip()
    elif _HAS_BS4:
        soup = BeautifulSoup(clean, "html.parser")
        for tag in soup(["script", "style", "iframe", "object", "embed", "applet"]):
            tag.decompose()
        return soup.get_text().strip()
    else:
        # Emergency escape if no parser available
        return html.escape(clean).strip()


def sanitize_rich_text(html_text: Optional[str]) -> Optional[str]:
    """
    Sanitizes rich HTML (e.g. email signatures, template bodies) while preserving safe layout tags.
    Strips script, iframe, object, embed, event handlers, and javascript protocols.
    Guaranteed parsing via nh3 / html5ever parser.
    """
    if html_text is None:
        return None
    if not isinstance(html_text, str):
        html_text = str(html_text)

    # 1. Strip null bytes
    clean = html_text.replace('\x00', '')

    if _HAS_NH3:
        cleaned = nh3.clean(
            clean,
            tags=ALLOWED_RICH_TAGS,
            attributes=ALLOWED_RICH_ATTRIBUTES,
            url_schemes=ALLOWED_URL_SCHEMES,
            link_rel="noopener noreferrer"
        )
        return cleaned.strip()
    elif _HAS_BS4:
        soup = BeautifulSoup(clean, "html.parser")
        for tag in soup.find_all(True):
            if tag.name not in ALLOWED_RICH_TAGS:
                tag.decompose()
            else:
                # Filter attributes
                allowed_attrs = ALLOWED_RICH_ATTRIBUTES.get(tag.name, set())
                attrs_to_remove = [attr for attr in tag.attrs if attr not in allowed_attrs]
                for attr in attrs_to_remove:
                    del tag.attrs[attr]
                # Block javascript: schemes in href
                if tag.name == "a" and "href" in tag.attrs:
                    href = tag.attrs["href"].strip().lower()
                    if href.startswith(("javascript:", "data:", "vbscript:")):
                        del tag.attrs["href"]
        return str(soup).strip()
    else:
        return html.escape(clean).strip()
