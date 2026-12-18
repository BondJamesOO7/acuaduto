import type { ActivityPage, NativeAmount, TokensPage } from '../../src/shared/networkData.js'

/** What the service needs from a network. A capability a network does not have is simply absent. */
export interface NetworkReader {
  balance(address: string): Promise<NativeAmount>
  tokens?(address: string, cursor: string | null): Promise<TokensPage>
  activity?(address: string, cursor: string | null): Promise<ActivityPage>
}
