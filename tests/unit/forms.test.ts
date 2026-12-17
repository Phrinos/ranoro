import { describe, it, expect } from 'vitest';
import { cleanObjectForFirestore } from '@/lib/forms';

describe('cleanObjectForFirestore', () => {
  it('convierte undefined a null, Date a ISO y stringFields null a cadena vacía', () => {
    const input = {
      name: null,
      notes: undefined,
      amount: 250,
      created: new Date('2026-12-15T12:00:00.000Z'),
      optional: undefined,
    };

    const result = cleanObjectForFirestore(input);
    expect(result.name).toBe('');
    expect(result.notes).toBe('');
    expect(result.amount).toBe(250);
    expect(result.created).toBe('2026-12-15T12:00:00.000Z');
    expect(result.optional).toBeNull();
  });

  it('preserva intactos objetos tipo Firestore Timestamp y FieldValue', () => {
    class FakeFieldValue {
      _methodName = 'serverTimestamp';
    }
    const fakeTimestamp = {
      seconds: 1765800000,
      nanoseconds: 0,
      toDate: () => new Date(1765800000 * 1000),
    };
    const fakeServerTs = new FakeFieldValue();

    const result = cleanObjectForFirestore({
      createdAt: fakeTimestamp,
      updatedAt: fakeServerTs,
      nested: { ts: fakeTimestamp },
    });

    expect(result.createdAt).toBe(fakeTimestamp);
    expect(result.updatedAt).toBe(fakeServerTs);
    expect((result.nested as Record<string, unknown>).ts).toBe(fakeTimestamp);
  });
});
