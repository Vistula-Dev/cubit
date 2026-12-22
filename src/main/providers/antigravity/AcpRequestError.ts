import { UserFacingError } from '../../UserFacingError.ts'
/** JSON-RPC 2.0 error returned by an Antigravity ACP server. */
export class AcpRequestError extends UserFacingError {
  readonly code: number
  readonly method: string
  readonly rpcMessage: string

  constructor(method: string, code: number, rpcMessage: string) {
    super(`ACP request ${method} failed (RPC ${code}).`)
    this.name = 'AcpRequestError'
    this.method = method
    this.code = code
    this.rpcMessage = rpcMessage
  }
}
