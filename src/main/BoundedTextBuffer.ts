/** Fixed-capacity string buffer that retains the latest characters in O(1) amortized time. */
export class BoundedTextBuffer {
  private readonly maxLength: number
  private chunks: string[] = []
  private head = 0
  private frontOffset = 0
  private totalLength = 0

  constructor(maxLength: number) {
    this.maxLength = Math.max(0, maxLength)
  }

  get length(): number {
    return this.totalLength
  }

  get isEmpty(): boolean {
    return this.totalLength === 0
  }

  append(chunk: string): void {
    if (!chunk || this.maxLength === 0) return
    if (chunk.length >= this.maxLength) {
      this.chunks = [chunk.slice(-this.maxLength)]
      this.head = 0
      this.frontOffset = 0
      this.totalLength = this.maxLength
      return
    }
    this.chunks.push(chunk)
    this.totalLength += chunk.length
    while (this.totalLength > this.maxLength) {
      const excess = this.totalLength - this.maxLength
      const available = this.chunks[this.head].length - this.frontOffset
      if (available <= excess) {
        this.totalLength -= available
        this.chunks[this.head] = ''
        this.head++
        this.frontOffset = 0
      } else {
        this.frontOffset += excess
        this.totalLength -= excess
        break
      }
    }
    if (this.head >= 1024 && this.head * 2 >= this.chunks.length) {
      this.chunks = this.chunks.slice(this.head)
      this.head = 0
    }
  }

  toString(): string {
    if (this.totalLength === 0) return ''
    if (this.head === this.chunks.length - 1)
      return this.frontOffset === 0
        ? this.chunks[this.head]
        : this.chunks[this.head].slice(this.frontOffset)
    if (this.head === 0 && this.frontOffset === 0) return this.chunks.join('')
    if (this.frontOffset > 0) {
      this.chunks[this.head] = this.chunks[this.head].slice(this.frontOffset)
      this.frontOffset = 0
    }
    return this.head === 0 ? this.chunks.join('') : this.chunks.slice(this.head).join('')
  }

  clear(): void {
    this.chunks = []
    this.head = 0
    this.frontOffset = 0
    this.totalLength = 0
  }
}
