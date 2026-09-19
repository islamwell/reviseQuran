import { validateProgress } from './progress-data.js';

// Browser drafts remain durable even when a request fails or another device wins a save.
export class SyncClient {
  constructor({ storage, fetcher = fetch, prefix, defaults, apply, status, draftId = crypto.randomUUID() }) {
    Object.assign(this, { storage, fetcher, prefix, defaults, apply, status, draftId });
    this.user = null; this.verified = false; this.configured = false;
    this.revision = 0; this.dirty = false; this.generation = 0; this.busy = null; this.conflict = false;
  }
  key() { return `${this.prefix}:account:${this.user.id}`; }
  persist() {
    const record = JSON.stringify({ user: this.user, data: this.data, revision: this.revision, dirty: this.dirty });
    // Each tab has its own recovery draft so another tab cannot erase unsent edits.
    this.storage.setItem(`${this.key()}:draft:${this.draftId}`, record);
    this.storage.setItem(this.key(), record);
  }
  select(user) {
    this.user = user; this.verified = false; this.conflict = false;
    const draft = JSON.parse(this.storage.getItem(`${this.key()}:draft:${this.draftId}`) || 'null');
    const cached = draft?.dirty ? draft : JSON.parse(this.storage.getItem(this.key()) || 'null');
    this.data = validateProgress(cached?.data || this.defaults());
    this.revision = Number.isSafeInteger(cached?.revision) ? cached.revision : 0;
    this.dirty = cached?.dirty === true;
    this.generation++;
    this.apply(structuredClone(this.data), user);
  }
  async start() {
    try {
      const active = this.storage.getItem(`${this.prefix}:active`);
      const cached = active && JSON.parse(this.storage.getItem(`${this.prefix}:account:${active}`) || 'null');
      if (cached?.user?.id === active) this.select(cached.user);
      const res = await this.fetcher('/api/auth', { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(10000) });
      const body = await res.json();
      if (!res.ok || body.success !== true || !Object.hasOwn(body, 'user')) throw new Error('Cloud unavailable');
      this.configured = body.configured === true;
      if (!body.user) {
        this.user = null;
        this.storage.removeItem(`${this.prefix}:active`);
        this.apply(null, null);
        this.status(this.configured ? 'Local only' : 'Cloud unavailable');
        return;
      }
      this.select(body.user);
      this.verified = true;
      this.storage.setItem(`${this.prefix}:active`, this.user.id);
      await this.sync();
    } catch { this.status('Saved on device · cloud unavailable'); }
  }
  changed(data) {
    if (!this.user) return;
    this.data = validateProgress(data);
    this.generation++; this.dirty = true;
    this.persist();
    this.status(this.conflict ? 'Conflict · choose a version' : (this.verified ? 'Saved on device · pending sync' : 'Saved on device · sign in to sync'));
  }
  async request(method = 'GET', payload) {
    const response = await this.fetcher('/api/sync', {
      method, credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(10000),
      headers: { 'X-Hifz-Account': this.user.id, ...(payload ? { 'Content-Type': 'application/json' } : {}) },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
    const body = await response.json();
    if (response.status === 409) { this.conflict = true; throw new Error('Conflict · choose a version'); }
    if (response.status === 401 || response.status === 403) { this.verified = false; throw new Error('Sign in again to sync'); }
    if (!response.ok || body.success !== true || body.userId !== this.user.id || !Number.isSafeInteger(body.revision)) throw new Error('Saved on device · sync failed');
    return body;
  }
  sync() {
    if (!this.user || !this.verified || this.conflict) return Promise.resolve();
    if (this.busy) return this.busy;
    this.busy = this.synchronize().finally(() => { this.busy = null; });
    return this.busy;
  }
  async synchronize() {
    try {
      this.status('Syncing…');
      const remote = await this.request();
      if (this.dirty && remote.revision !== this.revision) {
        this.conflict = true;
        this.status('Conflict · choose a version');
        return;
      }
      if (!this.dirty) {
        this.data = validateProgress(remote.data || this.defaults());
        this.revision = remote.revision;
        this.persist();
        this.apply(structuredClone(this.data), this.user);
      }
      while (this.dirty && this.verified && !this.conflict) {
        const generation = this.generation;
        const saved = await this.request('POST', { baseRevision: this.revision, data: this.data });
        this.revision = saved.revision;
        this.dirty = generation !== this.generation;
        this.persist();
      }
      this.status(this.revision ? 'Synced' : 'Cloud ready · no saved progress yet');
    } catch (error) { this.status(error.message || 'Saved on device · sync failed'); }
  }
  async resolve(choice) {
    if (!this.user || !this.verified || this.busy || !this.conflict) return;
    this.busy = (async () => {
      try {
        const generation = this.generation;
        const remote = await this.request();
        // Keep both versions recoverable before applying an explicit choice.
        this.storage.setItem(`${this.key()}:recovery:${Date.now()}`, JSON.stringify({ local: this.data, cloud: remote.data }));
        if (choice === 'cloud') {
          if (generation !== this.generation) throw new Error('Progress changed during recovery. Choose again.');
          this.data = validateProgress(remote.data || this.defaults());
          this.dirty = false;
          this.apply(structuredClone(this.data), this.user);
        } else if (choice === 'local') {
          this.dirty = true;
        } else throw new Error('Choose a version');
        this.revision = remote.revision;
        this.conflict = false;
        this.persist();
      } catch (error) { this.status(error.message); }
    })().finally(() => { this.busy = null; });
    await this.busy;
    if (!this.conflict) await this.sync();
  }
  async signOut() {
    if (this.busy) await this.busy;
    const response = await this.fetcher('/api/auth', { method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'logout' }) });
    const body = await response.json();
    if (!response.ok || body.success !== true) throw new Error('Could not sign out. Try again.');
    this.verified = false; this.user = null;
    this.storage.removeItem(`${this.prefix}:active`);
  }
}
