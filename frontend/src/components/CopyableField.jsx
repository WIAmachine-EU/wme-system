import React, { useState, useRef, useEffect } from 'react';
import { Copy, Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';

async function copyTextToClipboard(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below when Clipboard API is blocked (e.g. non-secure context)
    }
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.top = '-9999px';
    el.style.left = '-9999px';
    document.body.appendChild(el);
    el.select();
    el.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export default function CopyableField({ value, multiline = false, children }) {
  const { i18n } = useTranslation();
  const isKo = i18n.language?.startsWith('ko');
  const [copied, setCopied] = useState(false);
  const [hovered, setHovered] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const textValue = value === null || value === undefined ? '' : String(value);
  const hasValue = textValue.trim().length > 0;

  const handleCopy = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!hasValue) return;
    const ok = await copyTextToClipboard(textValue);
    if (ok) {
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1500);
    }
  };

  const enhancedChild = React.isValidElement(children)
    ? React.cloneElement(children, {
        style: {
          ...(children.props.style || {}),
          paddingRight: '38px',
          boxSizing: 'border-box',
        },
      })
    : children;

  return (
    <div style={{ position: 'relative', width: '100%' }}>
      {enhancedChild}
      <button
        type="button"
        onClick={handleCopy}
        disabled={!hasValue}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        aria-label={copied ? (isKo ? '복사됨' : 'Copied') : (isKo ? '복사' : 'Copy')}
        title={
          copied
            ? isKo ? '복사됨!' : 'Copied!'
            : hasValue
            ? isKo ? '복사' : 'Copy'
            : isKo ? '복사할 내용 없음' : 'Nothing to copy'
        }
        className="copyable-field-btn"
        style={{
          position: 'absolute',
          right: multiline ? '8px' : '6px',
          top: multiline ? '8px' : '50%',
          transform: multiline ? 'none' : 'translateY(-50%)',
          width: '26px',
          height: '26px',
          padding: 0,
          borderRadius: '6px',
          border: copied
            ? '1px solid rgba(16, 185, 129, 0.35)'
            : hovered && hasValue
            ? '1px solid rgba(10, 28, 143, 0.25)'
            : '1px solid transparent',
          background: copied
            ? 'rgba(16, 185, 129, 0.12)'
            : hovered && hasValue
            ? 'rgba(10, 28, 143, 0.08)'
            : 'transparent',
          color: copied
            ? '#059669'
            : hovered && hasValue
            ? 'var(--wia-blue, #0A1C8F)'
            : '#94a3b8',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: hasValue ? 'pointer' : 'default',
          opacity: hasValue ? 1 : 0.35,
          transition: 'all 0.15s ease',
          zIndex: 2,
        }}
      >
        {copied ? <Check size={14} strokeWidth={2.5} /> : <Copy size={14} />}
      </button>
      {copied && (
        <span
          style={{
            position: 'absolute',
            right: multiline ? '38px' : '36px',
            top: multiline ? '10px' : '50%',
            transform: multiline ? 'none' : 'translateY(-50%)',
            padding: '2px 6px',
            borderRadius: '5px',
            background: '#059669',
            color: '#ffffff',
            fontSize: '0.68rem',
            fontWeight: 700,
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
            zIndex: 3,
            boxShadow: '0 2px 6px rgba(5, 150, 105, 0.28)',
          }}
        >
          {isKo ? '복사됨' : 'Copied'}
        </span>
      )}
    </div>
  );
}
