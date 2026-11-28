import React from 'react';
import { ArrowLeft, Building2, FileText, Scale, ShieldCheck } from 'lucide-react';
import WiaLogo from '../components/WiaLogo';

export default function Impressum({ onBack, onNavigate }) {
  const handleLinkClick = (e, path) => {
    if (onNavigate && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      onNavigate(path);
    }
  };

  const handleBackClick = () => {
    if (onBack) {
      onBack();
    } else {
      window.location.href = '/';
    }
  };

  return (
    <div style={{
      minHeight: '100vh',
      backgroundColor: '#f8fafc',
      color: '#1e293b',
      padding: '32px 16px 64px'
    }}>
      <div style={{ maxWidth: '860px', margin: '0 auto' }}>
        {/* Header Bar */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '16px',
          marginBottom: '24px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <WiaLogo variant="horizontal" size="small" />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <a
              href="/privacy"
              onClick={(e) => handleLinkClick(e, '/privacy')}
              style={{
                fontSize: '0.88rem',
                fontWeight: 600,
                color: 'var(--wia-blue, #0A1C8F)',
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: '8px',
                border: '1px solid rgba(10, 28, 143, 0.2)',
                backgroundColor: '#ffffff'
              }}
            >
              <ShieldCheck size={16} />
              Privacy Policy
            </a>
            <button
              type="button"
              onClick={handleBackClick}
              style={{
                fontSize: '0.88rem',
                fontWeight: 600,
                color: '#ffffff',
                backgroundColor: 'var(--wia-blue, #0A1C8F)',
                border: 'none',
                borderRadius: '8px',
                padding: '8px 16px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <ArrowLeft size={16} />
              Back to WMEINS
            </button>
          </div>
        </div>

        {/* Main Document Card */}
        <article style={{
          backgroundColor: '#ffffff',
          borderRadius: '14px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 4px 20px rgba(15, 23, 42, 0.05)',
          padding: '40px 36px',
          lineHeight: 1.7
        }}>
          <header style={{ borderBottom: '2px solid #e2e8f0', paddingBottom: '20px', marginBottom: '28px' }}>
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              fontSize: '0.78rem',
              fontWeight: 700,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              color: 'var(--wia-blue, #0A1C8F)',
              backgroundColor: 'rgba(10, 28, 143, 0.08)',
              padding: '4px 10px',
              borderRadius: '999px',
              marginBottom: '12px'
            }}>
              <Building2 size={14} />
              Legal Notice (DDG § 5)
            </div>
            <h1 style={{ fontSize: '1.85rem', fontWeight: 800, color: '#0f172a', margin: '0 0 8px' }}>
              IMPRINT (IMPRESSUM)
            </h1>
            <p style={{ margin: 0, color: '#475569', fontSize: '0.96rem' }}>
              Information pursuant to Section 5 of the German Digital Services Act (DDG)
            </p>
          </header>

          <section style={{ marginBottom: '24px' }}>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, color: '#0f172a', margin: '0 0 8px' }}>
              Operator / Legal Entity:
            </h2>
            <p style={{ margin: 0 }}>
              <strong>WIA Machine Tools Europe GmbH</strong><br />
              Alexander-Fleming-Ring 57<br />
              65428 Rüsselsheim, Germany
            </p>
          </section>

          <section style={{ marginBottom: '24px' }}>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, color: '#0f172a', margin: '0 0 8px' }}>
              Represented by (Managing Director / Geschäftsführer):
            </h2>
            <p style={{ margin: 0 }}>
              H.J. Jung
            </p>
          </section>

          <section style={{ marginBottom: '24px' }}>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, color: '#0f172a', margin: '0 0 8px' }}>
              Contact:
            </h2>
            <p style={{ margin: 0 }}>
              Telephone: +49 (0) 6142 92560
              <br />
              Email:{' '}
              <a href="mailto:hopper77@wiamachine.com" style={{ color: 'var(--wia-blue, #0A1C8F)' }}>
                hopper77@wiamachine.com
              </a>
              <br />
              Website / Portal:{' '}
              <a href="https://www.wmeins.eu" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--wia-blue, #0A1C8F)' }}>
                https://www.wmeins.eu
              </a>
            </p>
          </section>

          <section style={{ marginBottom: '24px' }}>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, color: '#0f172a', margin: '0 0 8px' }}>
              Commercial Register (Handelsregister):
            </h2>
            <p style={{ margin: 0 }}>
              Registered at: Amtsgericht Darmstadt<br />
              Registration Number: HRB 98654
            </p>
          </section>

          <section style={{ marginBottom: '24px' }}>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, color: '#0f172a', margin: '0 0 8px' }}>
              VAT Identification Number (USt-IdNr.):
            </h2>
            <p style={{ margin: 0 }}>
              VAT ID pursuant to Section 27a of the German Value Added Tax Act (UStG):<br />
              DE 812 527 957
            </p>
          </section>

          <section style={{ marginBottom: '24px' }}>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, color: '#0f172a', margin: '0 0 8px' }}>
              Responsible for Content pursuant to Section 18 (2) MStV:
            </h2>
            <p style={{ margin: 0 }}>
              H.J. Jung<br />
              Alexander-Fleming-Ring 57, 65428 Rüsselsheim, Germany
            </p>
          </section>

          <section style={{
            padding: '18px 20px',
            borderRadius: '10px',
            backgroundColor: '#f8fafc',
            border: '1px solid #e2e8f0'
          }}>
            <h2 style={{
              fontSize: '1.02rem',
              fontWeight: 700,
              color: '#0f172a',
              margin: '0 0 8px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}>
              <Scale size={17} color="#0A1C8F" />
              Notice Regarding Dispute Resolution:
            </h2>
            <p style={{ margin: 0, color: '#334155', fontSize: '0.94rem' }}>
              This platform (WMEINS &ndash; WIA Machine Europe Integrated Network System) is an internal
              and B2B partner portal intended exclusively for commercial users and authorized dealers.
              We are neither willing nor obliged to participate in dispute resolution proceedings before a
              consumer arbitration board (Verbraucherschlichtungsstelle).
            </p>
          </section>

          {/* Footer Navigation */}
          <footer style={{
            marginTop: '32px',
            paddingTop: '20px',
            borderTop: '1px solid #e2e8f0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
            fontSize: '0.84rem',
            color: '#64748b'
          }}>
            <span>&copy; {new Date().getFullYear()} WIA Machine Tools Europe GmbH</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <a
                href="/privacy"
                onClick={(e) => handleLinkClick(e, '/privacy')}
                style={{ color: 'var(--wia-blue, #0A1C8F)', fontWeight: 600, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
              >
                <FileText size={14} />
                Privacy Policy
              </a>
              <span>|</span>
              <span style={{ fontWeight: 700, color: '#0f172a' }}>Imprint (Impressum)</span>
            </div>
          </footer>
        </article>
      </div>
    </div>
  );
}

