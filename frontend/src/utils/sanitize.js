import DOMPurify from 'dompurify'

/**
 * Sanitize HTML content before rendering via dangerouslySetInnerHTML.
 * Strips script tags, event handlers (onload, onerror), and javascript: URIs.
 * 
 * @param {string} dirtyHtml
 * @returns {string} Sanitized safe HTML
 */
export function sanitizeHtml(dirtyHtml) {
  if (!dirtyHtml || typeof dirtyHtml !== 'string') {
    return ''
  }
  return DOMPurify.sanitize(dirtyHtml, {
    USE_PROFILES: { html: true },
    ALLOWED_TAGS: [
      'p', 'b', 'i', 'em', 'strong', 'a', 'ul', 'ol', 'li', 'br', 'span',
      'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead', 'tbody',
      'tr', 'th', 'td', 'blockquote', 'hr', 'img', 'sub', 'sup', 'code', 'pre'
    ],
    ALLOWED_ATTR: ['href', 'target', 'rel', 'src', 'alt', 'class', 'style', 'width', 'height', 'align'],
    FORBID_TAGS: ['script', 'style', 'iframe', 'frame', 'object', 'embed', 'base'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'formaction'],
  })
}

export default sanitizeHtml
