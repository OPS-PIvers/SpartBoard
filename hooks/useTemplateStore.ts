import type { AnyTemplate } from '@/types';

const STORAGE_KEY = 'mock_dashboard_templates';

class MockTemplateStore {
  private static instance: MockTemplateStore;
  private items = new Map<string, AnyTemplate>();
  private hydrated = false;

  private constructor() {
    // Private constructor enforces singleton via getInstance()
  }

  static getInstance(): MockTemplateStore {
    if (!MockTemplateStore.instance) {
      MockTemplateStore.instance = new MockTemplateStore();
    }
    return MockTemplateStore.instance;
  }

  private hydrate(): void {
    if (this.hydrated) return;
    this.hydrated = true;
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as AnyTemplate[];
        for (const t of parsed) this.items.set(t.id, t);
      }
    } catch (_err) {
      // sessionStorage unavailable (sandboxed iframe, quota exceeded, or
      // private-browsing mode). Falls back to in-memory only — not actionable
      // in production since this store is auth-bypass / E2E only.
    }
  }

  private persist(): void {
    try {
      sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(Array.from(this.items.values()))
      );
    } catch (_err) {
      // sessionStorage unavailable (sandboxed iframe, quota exceeded, or
      // private-browsing mode). Falls back to in-memory only — not actionable
      // in production since this store is auth-bypass / E2E only.
    }
  }

  save(template: AnyTemplate): void {
    this.hydrate();
    this.items.set(template.id, template);
    this.persist();
  }

  remove(id: string): void {
    this.hydrate();
    this.items.delete(id);
    this.persist();
  }

  getAll(): AnyTemplate[] {
    this.hydrate();
    return Array.from(this.items.values()).sort(
      (a, b) => b.createdAt - a.createdAt
    );
  }
}

export const mockTemplateStore = MockTemplateStore.getInstance();
