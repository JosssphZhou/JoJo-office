/** Update existing connections as TURN credentials rotate; returning false asks the caller to rebuild. */
export function updatePeerIce(peer: RTCPeerConnection, iceServers: RTCIceServer[]): boolean {
  try {
    const current = peer.getConfiguration();
    if (JSON.stringify(current.iceServers ?? []) === JSON.stringify(iceServers)) return true;
    peer.setConfiguration({ ...current, iceServers });
    peer.restartIce();
    return true;
  } catch { return false; }
}

export interface RoomVoiceConfig {
  iceServers: RTCIceServer[];
  enabled: boolean;
  generation: string;
  /** On the owner's local office, only these cloud peers are subject to this transport. */
  peerIds?: string[];
}
