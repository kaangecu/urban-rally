import { Timestamp, type DocumentReference, type Firestore, type Transaction } from 'firebase-admin/firestore';

export interface Membership {
  ref: DocumentReference;
  teamRef: DocumentReference;
  joinedAt?: Date;
}

/**
 * Every member doc of a uid, at every team and event. Member docs carry
 * `id: uid`, so one collection-group query finds them (index in
 * firestore.indexes.json). Inside a transaction the read is part of it.
 */
export async function membershipsOf(db: Firestore, uid: string, tx?: Transaction): Promise<Membership[]> {
  const query = db.collectionGroup('members').where('id', '==', uid);
  const snap = tx ? await tx.get(query) : await query.get();
  return snap.docs.map((doc) => {
    const joinedAt = doc.get('joinedAt');
    return { ref: doc.ref, teamRef: doc.ref.parent.parent!, joinedAt: joinedAt instanceof Timestamp ? joinedAt.toDate() : undefined };
  });
}
