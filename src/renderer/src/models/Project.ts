export class Project {
  public readonly id = crypto.randomUUID()
  public name: string
  public description: string
  public color: string

  constructor(name: string, description: string, color: string) {
    this.name = name
    this.description = description
    this.color = color
  }

  edit(name: string, description: string, color: string): void {
    this.name = name
    this.description = description
    this.color = color
  }
}
