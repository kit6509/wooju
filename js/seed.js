// 처음 시작할 때 넣어 두는 데이터 (이후 관리자 화면에서 모두 고칠 수 있다)
import { DEFAULT_COLORS } from './logic.js';

export function seedFamily(db) {
  const base = { status: 'active', kind: 'basic', fields: [] };
  const acts = [
    { id: 'rhythm', name: '리듬체조', icon: '🤸', color: '#ec6aa0', category: '운동', days: [1, 5] },
    { id: 'montessori', name: '몬테소리', icon: '🎨', color: '#f2a03d', category: '학원', days: [2] },
    {
      id: 'climbing', name: '클라이밍', icon: '🧗', color: '#3fae6b', category: '운동', days: [4],
      kind: 'climbing', colors: DEFAULT_COLORS.map((c) => ({ ...c })),
    },
    { id: 'swim', name: '수영', icon: '🏊', color: '#3f9bea', category: '운동', days: [6] },
    { id: 'piano', name: '피아노', icon: '🎹', color: '#8a6ce0', category: '학원', days: [6], homeworkTimes: 10 },
  ];
  acts.forEach((a, i) => db.set('activities', a.id, { ...base, ...a, order: i + 1 }));

  // 보상은 예시입니다. 관리자 화면에서 마음대로 고치세요.
  db.set('rewards', 'reward1', { name: '아이스크림', picture: '🍦', cost: 10, order: 1, hidden: false });
  db.set('rewards', 'reward2', { name: '작은 선물', picture: '🎁', cost: 20, order: 2, hidden: false });

  db.set('settings', 'main', { senderName: '엄마', levelSeen: {}, attendEvery5: true, climbEvery5: true, createdAt: Date.now() });
}
