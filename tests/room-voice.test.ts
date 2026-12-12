import test from 'node:test';
import assert from 'node:assert/strict';
import { updatePeerIce } from '../src/client/features/room/voice-ice.ts';

test('a changed TURN credential updates and renegotiates a live connection', () => {
  let configuration = { iceServers: [{ urls: 'turn:test.invalid', credential: 'old' }], iceTransportPolicy: 'relay' };
  let restarted = 0;
  const peer = {
    getConfiguration: () => configuration,
    setConfiguration: (next: typeof configuration) => {
      configuration = next;
    },
    restartIce: () => {
      restarted++;
    },
  };
  assert.equal(
    updatePeerIce(peer as unknown as RTCPeerConnection, [{ urls: 'turn:test.invalid', credential: 'fresh' }]),
    true,
  );
  assert.equal(configuration.iceServers[0].credential, 'fresh');
  assert.equal(configuration.iceTransportPolicy, 'relay');
  assert.equal(restarted, 1);
  updatePeerIce(peer as unknown as RTCPeerConnection, [{ urls: 'turn:test.invalid', credential: 'fresh' }]);
  assert.equal(restarted, 1, 'an unchanged config does not interrupt voice');
});

test('rejected ICE reconfiguration reports that the connection needs rebuilding', () => {
  const peer = {
    getConfiguration: () => ({}),
    setConfiguration: () => {
      throw new Error('closed');
    },
    restartIce: () => assert.fail('must not restart rejected config'),
  };
  assert.equal(updatePeerIce(peer as unknown as RTCPeerConnection, [{ urls: 'turn:test.invalid' }]), false);
});

test('federation generations rebuild only remote connections and retain the microphone', async () => {
  const { Voice } = await import('../src/client/voice.ts');
  const { store } = await import('../src/client/state/index.ts');
  const savedPeers = store.peers;
  const savedYou = store.you;
  const savedIce = store.ice;
  const microphone = { id: 'existing-microphone' };
  const local = { pc: {} };
  const remote = { pc: {} };
  const rebuilt: string[] = [];
  const dropped: string[] = [];
  const subject = Object.assign(Object.create(Voice.prototype), {
    conns: new Map([
      ['local-peer', local],
      ['cloud-peer', remote],
    ]),
    roomPeers: new Set<string>(),
    roomVoiceDisabled: new Set<string>(),
    roomGeneration: '',
    mic: microphone,
    drop(id: string) {
      dropped.push(id);
      this.conns.delete(id);
    },
    connect(id: string) {
      rebuilt.push(id);
      const connection = { pc: {} };
      this.conns.set(id, connection);
      return connection;
    },
  }) as InstanceType<typeof Voice>;
  try {
    store.you = 'owner';
    store.peers = new Map([
      ['local-peer', { id: 'local-peer' }],
      ['cloud-peer', { id: 'cloud-peer' }],
    ]) as typeof store.peers;
    subject.configureRoom({
      enabled: true,
      generation: 'first',
      iceServers: [{ urls: 'turn:test.invalid' }],
      peerIds: ['cloud-peer'],
    });
    assert.deepEqual(dropped, ['cloud-peer']);
    assert.deepEqual(rebuilt, ['cloud-peer']);
    assert.equal(subject.conns.get('local-peer'), local);
    assert.equal(subject.inVoice, true);
    subject.configureRoom({ enabled: false, generation: 'first', iceServers: [], peerIds: ['cloud-peer'] });
    assert.equal(subject.conns.has('cloud-peer'), false);
    assert.equal(subject.conns.get('local-peer'), local);
    await subject.handleSignal('cloud-peer', { candidate: null });
    assert.deepEqual(rebuilt, ['cloud-peer'], 'late signals after disconnect cannot reopen remote audio');
  } finally {
    store.peers = savedPeers;
    store.you = savedYou;
    store.ice = savedIce;
  }
});
