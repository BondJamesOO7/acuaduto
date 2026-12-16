/** The error code of a promise that is expected to reject with an EngineError, or "resolved" when it does not. */
export async function rejectionCode(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
    return 'resolved'
  } catch (error) {
    return typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : 'unknown'
  }
}
