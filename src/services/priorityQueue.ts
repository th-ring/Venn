/**
 * Generic Binary Min-Heap Priority Queue for Dijkstra and graph searches
 */
export class PriorityQueue<T> {
  private heap: T[] = [];
  private compare: (a: T, b: T) => number;

  constructor(compare: (a: T, b: T) => number) {
    this.compare = compare;
  }

  public get size(): number {
    return this.heap.length;
  }

  public isEmpty(): boolean {
    return this.heap.length === 0;
  }

  public push(item: T): void {
    this.heap.push(item);
    this.bubbleUp(this.heap.length - 1);
  }

  public pop(): T | undefined {
    if (this.heap.length === 0) return undefined;
    const top = this.heap[0];
    const bottom = this.heap.pop()!;
    if (this.heap.length > 0) {
      this.heap[0] = bottom;
      this.bubbleDown(0);
    }
    return top;
  }

  private bubbleUp(index: number): void {
    const heap = this.heap;
    const compare = this.compare;
    const item = heap[index];
    while (index > 0) {
      const parentIndex = (index - 1) >> 1;
      const parent = heap[parentIndex];
      if (compare(item, parent) < 0) {
        heap[index] = parent;
        index = parentIndex;
      } else {
        break;
      }
    }
    heap[index] = item;
  }

  private bubbleDown(index: number): void {
    const heap = this.heap;
    const compare = this.compare;
    const length = heap.length;
    const item = heap[index];
    while (true) {
      const leftIndex = (index << 1) + 1;
      if (leftIndex >= length) break;
      const rightIndex = leftIndex + 1;
      let smallestIdx = leftIndex;
      let smallestVal = heap[leftIndex];

      if (rightIndex < length) {
        const rightVal = heap[rightIndex];
        if (compare(rightVal, smallestVal) < 0) {
          smallestIdx = rightIndex;
          smallestVal = rightVal;
        }
      }

      if (compare(smallestVal, item) < 0) {
        heap[index] = smallestVal;
        index = smallestIdx;
      } else {
        break;
      }
    }
    heap[index] = item;
  }
}
