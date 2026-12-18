import { readCertificateCode } from '@/config/professionalLearning';
import {
  CODE_ALPHABET_SIZE,
  CODE_LENGTH,
  certificateCode as serverCode,
} from '@/functions/src/plProgressLogic';
import { describe, expect, it } from 'vitest';
import {
  certificateFields,
  parseCertificate,
  categoryText,
  certificateDocument,
  keepCertifiedText,
  parseRecord,
  topicsText,
} from '@/config/professionalLearningRecords';

const raw = {
  email: 't@orono.k12.mn.us',
  moduleId: 'm1',
  participant: 'Tess <Teacher>',
  title: 'Mandated reporter',
  provider: 'Orono Public Schools',
  hours: 1.5,
  category: 'C',
  topics: ['suicide', 'mental-health', 7],
  objective: 'Know when to report.',
  sponsor: 'Pat Author',
  startedAt: Date.UTC(2026, 11, 1, 12),
  completedAt: Date.UTC(2026, 11, 17, 12),
  score: 90,
  certificateCode: 'ABCDEFGHJKMN',
};

describe('parseRecord', () => {
  it('reads a record and drops one without a completion time', () => {
    const r = parseRecord('r1', raw);
    expect(r).toMatchObject({ id: 'r1', hours: 1.5, score: 90 });
    expect(r?.topics).toEqual(['suicide', 'mental-health']);
    expect(parseRecord('r2', { ...raw, completedAt: null })).toBeNull();
    expect(parseRecord('r3', null)).toBeNull();
  });
});

describe('Keep Certified text', () => {
  it('lists the upload fields, one per line', () => {
    const r = parseRecord('r1', raw);
    if (!r) throw new Error('no record');
    const lines = keepCertifiedText(r).split('\n');
    expect(lines[0]).toBe('Title: Mandated reporter');
    expect(lines).toContain('Provider: Orono Public Schools');
    expect(lines).toContain('Clock hours: 1.5');
    expect(lines).toContain('Category: Staff development (C)');
    expect(lines).toContain(
      'Topics: Mental illness warning signs, Suicide prevention'
    );
    expect(lines).toContain('Objective: Know when to report.');
    expect(lines).toContain('Certificate code: ABCDEFGHJKMN');
    expect(lines.some((l) => l.startsWith('Start date: '))).toBe(true);
    expect(lines.some((l) => l.startsWith('End date: '))).toBe(true);
  });

  it('leaves out empty fields', () => {
    const r = parseRecord('r1', { ...raw, topics: [], category: '' });
    if (!r) throw new Error('no record');
    const text = keepCertifiedText(r);
    expect(text).not.toContain('Topics:');
    expect(text).not.toContain('Category:');
  });
});

describe('certificate', () => {
  it('prints the snapshot fields, escaped, with no score or email', () => {
    const r = parseRecord('r1', raw);
    if (!r) throw new Error('no record');
    const doc = certificateDocument(r);
    expect(doc.body).toContain('Tess &lt;Teacher&gt;');
    expect(doc.body).toContain('Mandated reporter');
    expect(doc.body).toContain('Staff development (C)');
    expect(doc.body).toContain('Pat Author');
    expect(doc.body).toContain('ABCDEFGHJKMN');
    expect(doc.body).not.toContain('90%');
    expect(doc.body).not.toContain('t@orono.k12.mn.us');
  });

  it('names categories and topics by their labels', () => {
    expect(categoryText('A')).toBe('Coursework (A)');
    expect(categoryText('nope')).toBe('');
    expect(topicsText(['reading'])).toBe('Reading preparation');
  });
});

describe('a record with no hours', () => {
  it('leaves clock hours off the copy and the certificate', () => {
    const r = parseRecord('r1', { ...raw, hours: 0 });
    if (!r) throw new Error('no record');
    expect(keepCertifiedText(r)).not.toContain('Clock hours');
    expect(certificateDocument(r).body).not.toContain('Clock hours');
  });
});

describe('a path record', () => {
  it('reads its kind and lists the route modules on the certificate', () => {
    const r = parseRecord('r1', {
      ...raw,
      kind: 'path',
      moduleTitles: ['Classroom routines', 'Data <privacy>', 3],
    });
    if (!r) throw new Error('no record');
    expect(r.kind).toBe('path');
    expect(r.moduleTitles).toEqual(['Classroom routines', 'Data <privacy>']);
    expect(certificateDocument(r).body).toContain(
      '<b>Includes:</b> Classroom routines, Data &lt;privacy&gt;'
    );
    expect(parseRecord('r2', raw)).toMatchObject({
      kind: 'module',
      moduleTitles: [],
    });
  });
});

describe('the certificate check', () => {
  it('reads only codes the server can make', () => {
    for (let i = 0; i < 50; i++) {
      const code = serverCode(
        Uint8Array.from({ length: CODE_LENGTH }, () =>
          Math.floor(Math.random() * CODE_ALPHABET_SIZE)
        )
      );
      expect(readCertificateCode(code.toLowerCase())).toBe(code);
    }
    expect(readCertificateCode('ABCD-EFGH-JKMN')).toBe('ABCDEFGHJKMN');
    expect(readCertificateCode('ABCDEFGHJKM0')).toBe('');
    expect(readCertificateCode('ABC')).toBe('');
  });

  it('puts a QR code and the check link on the printed certificate', () => {
    const r = parseRecord('r1', raw);
    if (!r) throw new Error('no record');
    const body = certificateDocument(r, 'https://spartboard.web.app').body;
    expect(body).toContain(
      encodeURIComponent(
        'https://spartboard.web.app/learning/check/ABCDEFGHJKMN'
      )
    );
    expect(body).toContain('Check at spartboard.web.app/learning/check');
    expect(certificateDocument(r).body).not.toContain('<img');
  });

  it('shows only the public fields of a stored certificate', () => {
    const c = parseCertificate({ ...raw, code: 'X', email: 'x' });
    if (!c) throw new Error('no certificate');
    expect(Object.keys(c)).not.toContain('email');
    expect(certificateFields(c).map(([k]) => k)).toContain('Participant');
    expect(parseCertificate({ title: 'x' })).toBeNull();
  });
});
