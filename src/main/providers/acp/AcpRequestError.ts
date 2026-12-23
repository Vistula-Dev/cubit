import { UserFacingError } from '../../UserFacingError.ts'
export class AcpRequestError extends UserFacingError {
  readonly code: number
  readonly method: string
  readonly rpcMessage: string

  constructor(method: string, code: number, rpcMessage: string) {
    super(`ACP request ${method} failed (RPC ${code}).`, { cause: rpcMessage })
    this.name = 'AcpRequestError'
    this.method = method
    this.code = code
    this.rpcMessage = rpcMessage
  }
}
