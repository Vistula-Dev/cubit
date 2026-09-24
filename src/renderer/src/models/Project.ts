import type { ProjectCheck } from '../../../shared/checks'

export class Project {
  public readonly id: string
  public name: string
  public description: string
  public color: string
  public readonly repositoryLocation: string
  public checks: ProjectCheck[]

  constructor(
    name: string,
    description: string,
    color: string,
    repositoryLocation: string,
    id: string = crypto.randomUUID(),
    checks: ProjectCheck[] = []
  ) {
    this.id = id
    this.name = name
    this.description = description
    this.color = color
    this.repositoryLocation = repositoryLocation
    this.checks = checks
  }

  edit(
    name: string,
    description: string,
    color: string,
    checks: ProjectCheck[] = this.checks
  ): void {
    this.name = name
    this.description = description
    this.color = color
    this.checks = checks
  }
}
