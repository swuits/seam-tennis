import * as Haptics from 'expo-haptics';
import { AccessibilityInfo, Platform } from 'react-native';
import { DRILL_TEMPLATES } from '@/domain/practice';
import { announceScore, buzz } from '@/lib/feedback';
import { selectMatches, selectSessions, useAppStore } from '@/store/useAppStore';

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  selectionAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning' },
}));

beforeEach(() => {
  useAppStore.getState().resetAll();
  useAppStore.getState().setSettings({ haptics: true });
  jest.clearAllMocks();
});

describe('feedback', () => {
  test('only VoiceOver is told the score directly; other platforms read the live scoreboard', () => {
    const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    const original = Platform.OS;
    Object.defineProperty(Platform, 'OS', { get: () => 'web', configurable: true });
    announceScore('Fifteen love.');
    expect(say).not.toHaveBeenCalled();
    Object.defineProperty(Platform, 'OS', { get: () => 'ios', configurable: true });
    announceScore('Fifteen love.');
    expect(say).toHaveBeenCalledWith('Fifteen love.');
    Object.defineProperty(Platform, 'OS', { get: () => original, configurable: true });
  });

  test('haptics by event and setting', async () => {
    const original = Platform.OS;
    Object.defineProperty(Platform, 'OS', { get: () => 'ios' });
    buzz('point');
    buzz('game');
    buzz('set');
    buzz('warning');
    buzz();
    await Promise.resolve();
    expect(Haptics.impactAsync).toHaveBeenCalled();
    expect(Haptics.selectionAsync).toHaveBeenCalled();
    jest.clearAllMocks();
    useAppStore.getState().setSettings({ haptics: false });
    buzz('point');
    expect(Haptics.impactAsync).not.toHaveBeenCalled();
    Object.defineProperty(Platform, 'OS', { get: () => original });
  });
});

describe('store', () => {
  test('match lifecycle through the store', () => {
    const s = useAppStore.getState();
    const m = s.createMatch({ myName: 'Me', opponentName: 'Alex' });
    const again = s.createMatch({ myName: 'Me', opponentName: 'alex ' });
    expect(again.opponentId).toBe(m.opponentId); // same opponent, case-insensitive
    s.addPoint(m.id, { winner: 'me' });
    s.addPoint(m.id, { winner: 'opp' });
    const [p1, p2] = useAppStore.getState().matches[m.id].points;
    s.updatePoint(m.id, p1.id, { winner: 'opp' });
    s.removePoint(m.id, p2.id);
    s.undoPoint(m.id);
    s.addMatchSegment(m.id, { index: 0, uri: 'x', offset: 0 });
    s.addComment(m.id, { t: 3, author: 'Me', body: 'note' });
    const after = useAppStore.getState().matches[m.id];
    expect(after.points).toHaveLength(0);
    expect(after.video).toHaveLength(1);
    expect(after.comments[0].body).toBe('note');
    expect(selectMatches(useAppStore.getState())).toHaveLength(2);
    s.deleteMatch(m.id);
    expect(useAppStore.getState().matches[m.id]).toBeUndefined();
    expect(useAppStore.getState().tombstones).toEqual([{ kind: 'match', id: m.id }]);
    expect(s.ensureOpponent('   ')).toBeUndefined();
    s.mutateMatch('missing', (x) => x); // no-op, no throw
  });

  test('practice lifecycle through the store', () => {
    const s = useAppStore.getState();
    const session = s.createSession('  ', [DRILL_TEMPLATES[0]]);
    expect(session.title).toBe('Practice');
    const drillId = session.drills[0].id;
    s.recordAttempt(session.id, drillId, true);
    s.recordAttempt(session.id, drillId, false);
    s.undoAttempt(session.id, drillId);
    s.addDrill(session.id, DRILL_TEMPLATES[1]);
    s.addSessionSegment(session.id, { index: 0, uri: 'v', offset: 0 });
    s.endSession(session.id);
    const ended = useAppStore.getState().sessions[session.id];
    const endedAt = ended.endedAt;
    s.endSession(session.id);
    expect(useAppStore.getState().sessions[session.id].endedAt).toBe(endedAt);
    expect(ended.drills[0].attempts).toEqual([{ ok: true, t: undefined }]);
    expect(ended.drills).toHaveLength(2);
    expect(ended.video).toHaveLength(1);
    expect(selectSessions(useAppStore.getState())).toHaveLength(1);
    s.deleteSession(session.id);
    expect(useAppStore.getState().sessions[session.id]).toBeUndefined();
  });

  test('goals and settings merge', () => {
    useAppStore.getState().setGoals({ weeklyMinutes: 300 });
    expect(useAppStore.getState().goals.weeklyMatches).toBe(1);
    expect(useAppStore.getState().goals.weeklyMinutes).toBe(300);
    useAppStore.getState().clearTombstones([]);
  });
});
