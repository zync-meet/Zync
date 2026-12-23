import { describe, expect, it } from 'vitest';
import { addMessage, chatTitle, directChatId, fileSizeLabel, layoutMessages, mergeHistory, messagePreview, otherUid, type Chat, type ChatMessage } from './chat';

const message = (id: string, more: Partial<ChatMessage> = {}): ChatMessage => ({
  id, chatId: 'a_b', text: id, senderId: 'a', senderName: 'A', type: 'text', createdAt: '2026-01-05T10:00:00', ...more,
});

describe('chat', () => {
  it('finds the other person, also when an id contains an underscore', () => {
    expect(directChatId('b', 'a')).toBe('a_b');
    expect(otherUid('a_b', 'a')).toBe('b');
    expect(otherUid('demo_1_zoe', 'demo_1')).toBe('zoe');
    expect(otherUid('demo_1_zoe', 'zoe')).toBe('demo_1');
    expect(otherUid('group:1', 'a')).toBeNull();
    expect(otherUid('a_b', 'c')).toBeNull();
  });

  it('names a chat after the other person or the group', () => {
    const members = [{ uid: 'a', name: 'Ann' }, { uid: 'b', name: 'Ben' }];
    expect(chatTitle({ id: 'a_b', type: 'direct', members, unread: 0 } as Chat, 'a')).toBe('Ben');
    expect(chatTitle({ id: 'group:1', type: 'group', name: 'Design', members, unread: 0 } as Chat, 'a')).toBe('Design');
  });

  it('describes a message in one line', () => {
    expect(messagePreview(message('1', { deletedAt: 'x', text: null }))).toBe('Message deleted');
    expect(messagePreview(message('1', { type: 'project-invite', projectName: 'App' }))).toBe('Invitation to App');
    expect(messagePreview(message('1', { text: null, fileName: 'plan.pdf' }))).toBe('plan.pdf');
  });

  it('starts a new block for a new day, a new person or a pause', () => {
    const rows = layoutMessages([
      message('1'),
      message('2', { createdAt: '2026-01-05T10:01:00' }),
      message('3', { createdAt: '2026-01-05T10:02:00', senderId: 'b' }),
      message('4', { createdAt: '2026-01-05T10:30:00', senderId: 'b' }),
      message('5', { createdAt: '2026-01-06T10:30:00', senderId: 'b' }),
    ]);
    expect(rows.map((row) => row.first)).toEqual([true, false, true, true, true]);
    expect(rows.map((row) => !!row.day)).toEqual([true, false, false, false, true]);
  });

  it('keeps older pages when the newest page joins them, and drops them after a gap', () => {
    const [one, two, three, four] = ['1', '2', '3', '4'].map((id) => message(id));
    expect(mergeHistory([one, two, three], [two, three, four]).map((m) => m.id)).toEqual(['1', '2', '3', '4']);
    expect(mergeHistory([one], [three, four]).map((m) => m.id)).toEqual(['3', '4']);
    expect(addMessage([one], one)).toHaveLength(1);
  });

  it('writes file sizes', () => {
    expect(fileSizeLabel(10)).toBe('1 KB');
    expect(fileSizeLabel(1.5 * 1024 * 1024)).toBe('1.5 MB');
  });
});
