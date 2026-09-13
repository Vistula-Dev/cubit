export class Project {
  public readonly id: string
  public name: string
  public description: string
  public color: string
  public repositoryLocation: string | null

  constructor(
    name: string,
    description: string,
    color: string,
    repositoryLocation: string | null = null,
    id: string = crypto.randomUUID()
  ) {
    this.id = id
    this.name = name
    this.description = description
    this.color = color
    this.repositoryLocation = repositoryLocation
  }

  edit(name: string, description: string, color: string, repositoryLocation: string): void {
    this.name = name
    this.description = description
    this.color = color
    this.repositoryLocation = repositoryLocation
  }
}
