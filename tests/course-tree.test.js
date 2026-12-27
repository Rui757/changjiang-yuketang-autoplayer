import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';
import {
  findLeaf,
  inventoryStats,
  pendingVideos,
  planQueue,
} from '../src/course-tree.js';

const { config } = loadConfig();

function leaf(index, tag, title, completed = false, active = false) {
  return { index, tag, title, completed, active };
}

function makeSnapshot() {
  return {
    hasTree: true,
    leaves: [
      leaf(1, '视频', '视频一', false, false),
      leaf(2, '图文', '图文二', false, false),
      leaf(3, '视频', '视频三', false, true),
      leaf(4, '视频', '视频四', true, false),
      leaf(5, '视频', '视频五', false, false),
      leaf(6, '考试', '考试六', false, false),
    ],
  };
}

test('仅挑选未完成且类型为视频的知识点，并保持树顺序', () => {
  assert.deepEqual(pendingVideos(makeSnapshot(), config).map((item) => item.index), [1, 3, 5]);
  assert.deepEqual(
    inventoryStats(makeSnapshot(), config),
    { total: 6, done: 1, pendingVideos: 3, videoCount: 4, pendingNonVideo: 2 },
  );
});

test('curriculumOrder 按知识树升序，无视当前选中项', () => {
  const queue = planQueue(makeSnapshot(), { ...config, coreLogic: { ...config.coreLogic, order: 'curriculumOrder' } });
  assert.deepEqual(queue.map((item) => item.index), [1, 3, 5]);
});

test('continueFromActive 从当前待播视频开始，到末尾后回绕', () => {
  const queue = planQueue(makeSnapshot(), { ...config, coreLogic: { ...config.coreLogic, order: 'continueFromActive' } });
  assert.deepEqual(queue.map((item) => item.index), [3, 5, 1]);
});

test('当前项已完成或不是视频时，从它之后的待播视频开始再回绕', () => {
  const snapshot = makeSnapshot();
  snapshot.leaves.forEach((item) => (item.active = false));
  snapshot.leaves[3].active = true; // #4 已完成
  let queue = planQueue(snapshot, { ...config, coreLogic: { ...config.coreLogic, order: 'continueFromActive' } });
  assert.deepEqual(queue.map((item) => item.index), [5, 1, 3]);
  snapshot.leaves[3].active = false;
  snapshot.leaves[1].active = true; // #2 是待完成的图文，不是视频
  queue = planQueue(snapshot, { ...config, coreLogic: { ...config.coreLogic, order: 'continueFromActive' } });
  assert.deepEqual(queue.map((item) => item.index), [3, 5, 1]);
});

test('onlyIndex 只保留指定项，不存在或非待播视频时返回空队列', () => {
  assert.deepEqual(planQueue(makeSnapshot(), config, { onlyIndex: 5 }).map((item) => item.index), [5]);
  assert.deepEqual(planQueue(makeSnapshot(), config, { onlyIndex: 4 }), []);
  assert.deepEqual(planQueue({ hasTree: false, leaves: [] }, config), []);
});

test('findLeaf 优先按索引和标题匹配，标题重复时不会误认成别的类型', () => {
  const snapshot = makeSnapshot();
  assert.equal(findLeaf(snapshot, { index: 3, title: '视频三' }).index, 3);
  snapshot.leaves.push(leaf(7, '图文', '视频三', false, false));
  assert.equal(findLeaf(snapshot, { index: 3, title: '已改名' }), undefined);
  snapshot.leaves.push(leaf(8, '视频', '视频三', false, false));
  assert.equal(findLeaf(snapshot, { index: 99, title: '视频三', tag: '视频' }), undefined);
});
