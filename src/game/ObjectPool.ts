export class ObjectPool<T> {
  private readonly factory: () => T;
  private readonly resetFn: (item: T) => void;
  private readonly pool: T[] = [];
  private readonly active: Set<T> = new Set();

  constructor(
    factory: () => T,
    resetFn: (item: T) => void,
    initialCapacity = 0,
  ) {
    this.factory = factory;
    this.resetFn = resetFn;

    const capacity = Math.max(0, Math.floor(initialCapacity));
    for (let i = 0; i < capacity; i += 1) {
      this.pool.push(this.factory());
    }
  }

  acquire(): T {
    const item = this.pool.length > 0 ? (this.pool.pop() as T) : this.factory();
    this.active.add(item);
    return item;
  }

  release(item: T): void {
    if (!this.active.has(item)) {
      return;
    }
    this.active.delete(item);
    this.resetFn(item);
    this.pool.push(item);
  }

  releaseAll(): void {
    for (const item of this.active) {
      this.resetFn(item);
      this.pool.push(item);
    }
    this.active.clear();
  }

  activeCount(): number {
    return this.active.size;
  }

  pooledCount(): number {
    return this.pool.length;
  }
}
