export class Project {
  constructor(
    public readonly id: number,
    public name: string,
    public description: string
  ) {}

  edit(name: string, description: string): void {
    this.name = name
    this.description = description
  }
}
