import React from 'react';
import { ArrowLeft, Building2, ShieldCheck } from 'lucide-react';
import WiaLogo from '../components/WiaLogo';

export default function PrivacyPolicy({ onBack, onNavigate }) {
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

  const sectionHeadingStyle = {
    fontSize: '1.15rem',
    fontWeight: 700,
    color: '#0f172a',
    margin: '28px 0 10px',
    paddingBottom: '6px',
    borderBottom: '1px solid #f1f5f9'
  };

  const subHeadingStyle = {
    fontSize: '1.0rem',
    fontWeight: 700,
    color: '#1e293b',
    margin: '18px 0 8px'
  };

  const listStyle = {
    margin: '8px 0 14px',
    paddingLeft: '22px'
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
              href="/impressum"
              onClick={(e) => handleLinkClick(e, '/impressum')}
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
              <Building2 size={16} />
              Imprint (Impressum)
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
          lineHeight: 1.72,
          fontSize: '0.95rem'
        }}>
          <header style={{ borderBottom: '2px solid #e2e8f0', paddingBottom: '20px', marginBottom: '24px' }}>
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
              <ShieldCheck size={14} />
              GDPR (DSGVO) / BDSG / TDDDG Compliance Notice
            </div>
            <h1 style={{ fontSize: '1.85rem', fontWeight: 800, color: '#0f172a', margin: '0 0 8px' }}>
              PRIVACY POLICY (DATENSCHUTZERKLÄRUNG)
            </h1>
            <p style={{ margin: 0, color: '#475569', fontSize: '0.92rem' }}>
              Last Updated: November 2026 &nbsp;&bull;&nbsp; Prepared in accordance with EU GDPR, German BDSG, and German TDDDG
            </p>
          </header>

          {/* Section 1 */}
          <section>
            <h2 style={sectionHeadingStyle}>1. Overview and Scope</h2>
            <p style={{ margin: '0 0 12px' }}>
              This Privacy Policy informs authorized employees, regional sales managers (RSMs), and
              authorized B2B dealer representatives (&ldquo;Users&rdquo;) about the processing of personal data when
              accessing and using the WIA Machine Europe Integrated Network System (&ldquo;WMEINS&rdquo;,
              accessible at{' '}
              <a href="https://www.wmeins.eu" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--wia-blue, #0A1C8F)' }}>
                https://www.wmeins.eu
              </a>
              ).
            </p>
            <p style={{ margin: 0 }}>
              Processing is carried out in accordance with the EU General Data Protection Regulation
              (GDPR), the German Federal Data Protection Act (BDSG), and the German
              Telecommunications Digital Services Data Protection Act (TDDDG).
            </p>
          </section>

          {/* Section 2 */}
          <section>
            <h2 style={sectionHeadingStyle}>2. Data Controller and Data Protection Officer (DPO)</h2>
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
              gap: '16px',
              marginTop: '12px'
            }}>
              <div style={{ padding: '16px 18px', borderRadius: '10px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <div style={{ fontWeight: 700, color: '#0f172a', marginBottom: '6px' }}>
                  Controller pursuant to Art. 4 (7) GDPR:
                </div>
                <div>
                  <strong>WIA Machine Tools Europe GmbH</strong><br />
                  Alexander-Fleming-Ring 57, 65428 Rüsselsheim, Germany<br />
                  Email:{' '}
                  <a href="mailto:hopper77@wiamachine.com" style={{ color: 'var(--wia-blue, #0A1C8F)' }}>
                    hopper77@wiamachine.com
                  </a>
                  <br />
                  Telephone: +49 (0) 6142 92560
                </div>
              </div>
              <div style={{ padding: '16px 18px', borderRadius: '10px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <div style={{ fontWeight: 700, color: '#0f172a', marginBottom: '6px' }}>
                  Data Protection Officer (DPO):
                </div>
                <div>
                  <strong>J.Y Park</strong><br />
                  Alexander-Fleming-Ring 57, 65428 Rüsselsheim, Germany<br />
                  Email:{' '}
                  <a href="mailto:jypark@wiamachine.com" style={{ color: 'var(--wia-blue, #0A1C8F)' }}>
                    jypark@wiamachine.com
                  </a>
                </div>
              </div>
            </div>
          </section>

          {/* Section 3 */}
          <section>
            <h2 style={sectionHeadingStyle}>3. Categories of Personal Data, Purposes, and Legal Bases</h2>

            <h3 style={subHeadingStyle}>3.1 Account Onboarding, Authentication, and Mandatory Two-Factor Authentication (2FA)</h3>
            <p style={{ margin: '0 0 8px' }}>
              To ensure individual accountability and prevent unauthorized access, WMEINS uses
              personal business email addresses as unique login identifiers and enforces mandatory two-step
              verification (AAL2).
            </p>
            <ul style={listStyle}>
              <li>
                <strong>Data processed:</strong> Business email address (Login ID), display name (entered in User Profile),
                assigned role (SCM_ADMIN, RSM, DEALER), dealer company affiliation, department/region,
                cryptographically hashed password (Bcrypt / PBKDF2-SHA256), and FIDO2/WebAuthn passkey
                identifier (Supabase UID).
              </li>
              <li>
                <strong>Onboarding &amp; Password Recovery:</strong> When an administrator creates an account, a one-time
                invitation link (valid for 48 hours) is emailed to allow the user to set an initial password
                directly. Self-service password reset links are one-time tokens valid for 15 minutes.
              </li>
              <li>
                <strong>Purpose:</strong> User authentication, Role-Based Access Control (RBAC), dealer-level data
                isolation, and account security.
              </li>
              <li>
                <strong>Legal basis:</strong> Art. 6 (1) (b) GDPR (performance of a contract / B2B dealer portal access),
                Art. 6 (1) (f) GDPR (legitimate interest in IT security), and, for employees, Section 26 (1) BDSG.
              </li>
            </ul>

            <h3 style={subHeadingStyle}>3.2 Order Management, Vessel Tracking, and Operational Audit Trails</h3>
            <ul style={listStyle}>
              <li>
                <strong>Data processed:</strong> User ID and display name associated with order status transitions
                (OrderStatusHistory), timestamps, and operational remarks.
              </li>
              <li>
                <strong>Purpose:</strong> Ensuring traceability of machine tool orders, shipment arrivals, warehouse
                inventory confirmations, and promotion reservations in compliance with commercial
                documentation obligations.
              </li>
              <li>
                <strong>Legal basis:</strong> Art. 6 (1) (b) GDPR, Art. 6 (1) (c) GDPR (statutory commercial retention
                obligations), and Art. 6 (1) (f) GDPR.
              </li>
            </ul>

            <h3 style={subHeadingStyle}>3.3 IT Security, Server Logs, and Rate Limiting</h3>
            <ul style={listStyle}>
              <li>
                <strong>Data processed:</strong> IP address, date and time of access, HTTP request metadata, and
                authentication success/failure logs.
              </li>
              <li>
                <strong>Purpose:</strong> Protecting the platform against brute-force attacks (via automated rate limiting),
                diagnosing technical faults, and ensuring system stability.
              </li>
              <li>
                <strong>Important Notice for Employees:</strong> Authentication and audit logs are processed strictly for IT
                security, system integrity, and statutory commercial auditing. They are never used for
                automated employee behavioral or performance monitoring (<em>Verhaltens- und Leistungskontrolle</em>).
              </li>
              <li>
                <strong>Legal basis:</strong> Art. 6 (1) (f) GDPR (legitimate interest in system and network security).
              </li>
            </ul>

            <h3 style={subHeadingStyle}>3.4 Technically Necessary Local Storage (Section 25 (2) No. 2 TDDDG)</h3>
            <p style={{ margin: '0 0 12px' }}>
              WMEINS does not use marketing, advertising, or third-party analytics tracking cookies. The
              portal stores only technically necessary session and UI preference data in your browser&apos;s
              local storage / cookies (e.g., authentication session token, selected interface language, and
              map projection preference). Because these entries are strictly necessary to provide the
              requested B2B portal functionality, they are exempt from consent requirements under
              Section 25 (2) No. 2 TDDDG.
            </p>

            <h3 style={subHeadingStyle}>3.5 AI-Assisted Logistics Document &amp; Spreadsheet Processing</h3>
            <p style={{ margin: '0 0 8px' }}>
              WMEINS uses automated AI parsing services to extract non-personal commercial logistics
              data (such as P/O numbers, machine serial numbers, model codes, cargo dimensions,
              weights, and vessel schedules) from shipping documents and weekly HQ sales lists.
            </p>
            <ul style={listStyle}>
              <li>
                <strong>Privacy by Design (PII Sanitization):</strong> Before any file content is transmitted to an external AI
                API, automated server-side sanitization filters remove or redact personal contact fields (such
                as personal email addresses, phone numbers, and individual contact names). AI providers
                are engaged strictly under commercial API terms that prohibit model training on submitted
                data.
              </li>
              <li>
                <strong>Legal basis:</strong> Art. 6 (1) (f) GDPR (legitimate interest in efficient supply chain administration).
              </li>
            </ul>
          </section>

          {/* Section 4 */}
          <section>
            <h2 style={sectionHeadingStyle}>4. Recipients, Service Providers (Processors), and International Data Transfers</h2>
            <p style={{ margin: '0 0 8px' }}>
              We engage vetted external infrastructure providers acting as data processors under Data
              Processing Agreements (Art. 28 GDPR):
            </p>
            <ul style={listStyle}>
              <li>
                <strong>Cloud Hosting &amp; Database:</strong> Render Services, Inc. (application hosting and PostgreSQL
                database; EU region: Frankfurt).
              </li>
              <li>
                <strong>DNS, Edge Security &amp; File Storage:</strong> Cloudflare, Inc. (DNS routing, SSL/TLS encryption,
                and R2 document storage).
              </li>
              <li>
                <strong>Passkey / WebAuthn Authentication:</strong> Supabase, Inc. (FIDO2/WebAuthn credential
                verification; EU region: Frankfurt).
              </li>
              <li>
                <strong>Interactive Maritime Maps:</strong> Mapbox, Inc. (USA). When displaying 2D/3D vessel tracking
                maps, your browser establishes a direct connection to Mapbox servers, transmitting your IP
                address and technical browser metadata to the United States. Mapbox is certified under the
                EU-U.S. Data Privacy Framework (DPF), and IP addresses are retained by Mapbox only
                temporarily for operational security and billing integrity.
              </li>
              <li>
                <strong>Transactional Email Service:</strong> Resend (delivery of account invitations, password resets,
                and shipment notifications).
              </li>
              <li>
                <strong>AI Parsing API:</strong> Google Cloud Gemini API (processing of sanitized, non-personal
                logistics specifications).
              </li>
              <li>
                <strong>Maritime Tracking Data:</strong> TrackCargo (exchanges exclusively non-personal Bill of Lading
                numbers, vessel schedules, and AIS coordinates; no user personal data is transmitted).
              </li>
            </ul>
            <p style={{ margin: 0 }}>
              Where personal data is transferred outside the EU/EEA (e.g., to the United States), transfers
              are safeguarded by an adequacy decision of the European Commission (EU-U.S. Data
              Privacy Framework) and/or EU Standard Contractual Clauses (SCCs) pursuant to Art. 46 GDPR.
            </p>
          </section>

          {/* Section 5 */}
          <section>
            <h2 style={sectionHeadingStyle}>5. Data Retention, Statutory Archiving, and Account Anonymization</h2>
            <p style={{ margin: '0 0 8px' }}>
              Personal data is stored only for as long as necessary to fulfill the purposes described above
              or as required by statutory retention periods:
            </p>
            <ul style={listStyle}>
              <li>
                <strong>Active Accounts:</strong> Retained for the duration of the employment or B2B dealer business
                relationship.
              </li>
              <li>
                <strong>Offboarding &amp; Anonymization:</strong> Upon termination of employment, dealer personnel changes,
                or a valid erasure request, user accounts are immediately deactivated and subsequently
                anonymized (personal email addresses, display names, and authentication credentials are
                permanently overwritten with non-identifiable placeholders). Commercial order and status
                history records linked to the anonymized ID are retained for 6 to 10 years solely to comply
                with German commercial and tax retention laws (Section 257 HGB, Section 147 AO).
              </li>
              <li>
                <strong>Security &amp; Authentication Logs:</strong> Automatically rotated and deleted after 90 days unless
                longer retention is required to investigate a concrete security incident.
              </li>
            </ul>
          </section>

          {/* Section 6 */}
          <section>
            <h2 style={sectionHeadingStyle}>6. Data Security (Art. 32 GDPR)</h2>
            <p style={{ margin: 0 }}>
              We implement state-of-the-art technical and organizational measures, including end-to-end
              TLS/HTTPS encryption, Bcrypt / PBKDF2-SHA256 password hashing, mandatory two-factor authentication
              (Passkey/WebAuthn), strict Role-Based Access Control (RBAC) isolating dealer data by
              company ID, and automated rate limiting on authentication endpoints.
            </p>
          </section>

          {/* Section 7 */}
          <section>
            <h2 style={sectionHeadingStyle}>7. Your Rights as a Data Subject</h2>
            <p style={{ margin: '0 0 8px' }}>
              Under the GDPR, you have the following rights regarding your personal data:
            </p>
            <ul style={listStyle}>
              <li>Right of access (Art. 15 GDPR)</li>
              <li>Right to rectification (Art. 16 GDPR)</li>
              <li>Right to erasure / &ldquo;right to be forgotten&rdquo; (Art. 17 GDPR)</li>
              <li>Right to restriction of processing (Art. 18 GDPR)</li>
              <li>Right to data portability (Art. 20 GDPR)</li>
              <li>Right to object to processing based on legitimate interests (Art. 21 GDPR)</li>
            </ul>
            <p style={{ margin: '0 0 14px' }}>
              To exercise any of these rights, please contact us or our Data Protection Officer using the
              contact details in Section 2.
            </p>
            <div style={{
              padding: '16px 18px',
              borderRadius: '10px',
              backgroundColor: '#f8fafc',
              border: '1px solid #e2e8f0'
            }}>
              <div style={{ fontWeight: 700, color: '#0f172a', marginBottom: '6px' }}>
                Right to Lodge a Complaint (Art. 77 GDPR):
              </div>
              <p style={{ margin: 0 }}>
                You also have the right to lodge a complaint with a competent data protection supervisory
                authority, in particular in the Member State of your habitual residence, place of work, or
                place of the alleged infringement. The competent authority for our European headquarters is:<br />
                <strong>Der Hessische Beauftragte für Datenschutz und Informationsfreiheit (HBDI)</strong><br />
                Postfach 3163, 65021 Wiesbaden, Germany<br />
                <a href="https://datenschutz.hessen.de" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--wia-blue, #0A1C8F)' }}>
                  https://datenschutz.hessen.de
                </a>
              </p>
            </div>
          </section>

          {/* Section 8 */}
          <section>
            <h2 style={sectionHeadingStyle}>8. Updates to this Privacy Policy</h2>
            <p style={{ margin: 0 }}>
              We reserve the right to update this Privacy Policy to reflect changes in system functionality,
              sub-processors, or legal requirements. The current version is always accessible via the
              WMEINS login page and portal footer.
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
            <span>&copy; {new Date().getFullYear()} WIA Machine Tools Europe GmbH &mdash; Governed by EU GDPR &amp; German BDSG</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span style={{ fontWeight: 700, color: '#0f172a' }}>Privacy Policy</span>
              <span>|</span>
              <a
                href="/impressum"
                onClick={(e) => handleLinkClick(e, '/impressum')}
                style={{ color: 'var(--wia-blue, #0A1C8F)', fontWeight: 600, textDecoration: 'none' }}
              >
                Imprint (Impressum)
              </a>
            </div>
          </footer>
        </article>
      </div>
    </div>
  );
}

