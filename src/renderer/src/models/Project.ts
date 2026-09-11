export const projectColorSwatches = [
  '#b42318',
  '#c2410c',
  '#a16207',
  '#15803d',
  '#1d4ed8',
  '#7e22ce'
]

export class Project {
  public readonly id: number
  public name: string
  public description: string
  public color: string

  constructor(id: number, name: string, description: string, color = projectColorSwatches[0]) {
    this.id = id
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
