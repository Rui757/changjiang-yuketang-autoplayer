function clean(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * 在一次 page.evaluate 中读取整棵知识树和当前播放器标题，减少重复 CDP 往返。
 * 完成状态以目录条目里是否存在配置的 completedMarker 为准。
 */
export async function readCourseSnapshot(page, config) {
  const { selectors } = config.user;
  const raw = await page.evaluate(
    ({ s, targetLabel }) => {
      const tree = document.querySelector(s.courseTree);
      const items = [...document.querySelectorAll(s.leafItem)];
      const norm = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
      const leaves = items.map((el, zeroIndex) => {
        const tagEl = el.querySelector(s.leafTag);
        const titleEl = el.querySelector(s.leafTitle);
        return {
          index: zeroIndex + 1,
          tag: norm(tagEl?.innerText ?? tagEl?.textContent),
          title: norm(titleEl?.innerText ?? titleEl?.textContent),
          completed: Boolean(el.querySelector(s.completedMarker)),
          active: el.matches(s.activeLeaf),
        };
      });
      const video = document.querySelector(s.video);
      const activeEl = document.querySelector(s.activeLeaf);
      return {
        url: location.href,
        documentTitle: document.title,
        hasTree: Boolean(tree),
        leafCount: items.length,
        leaves,
        unitTitle: norm(document.querySelector(s.unitTitle)?.innerText),
        activeTitle: norm(activeEl?.querySelector(s.leafTitle)?.innerText),
        videoPresent: Boolean(video),
        targetLabel,
      };
    },
    { s: selectors, targetLabel: config.coreLogic.videoTypeText },
  );
  return raw;
}

export function pendingVideos(snapshot, config) {
  const label = config.coreLogic.videoTypeText;
  return snapshot.leaves
    .filter((leaf) => leaf.tag === label && !leaf.completed)
    .sort((a, b) => a.index - b.index);
}

export function completedVideos(snapshot, config) {
  const label = config.coreLogic.videoTypeText;
  return snapshot.leaves.filter((leaf) => leaf.tag === label && leaf.completed);
}

/**
 * 返回本次运行的计划队列，队列元素是知识树条目的稳定快照。
 * - curriculumOrder：知识树顺序。
 * - continueFromActive：当前选中项（若未完成且为视频）优先，按树顺序向后，末尾回绕到前面的待播项。
 */
export function planQueue(snapshot, config, { onlyIndex } = {}) {
  if (!snapshot?.hasTree || !Array.isArray(snapshot.leaves) || snapshot.leaves.length === 0) return [];
  let queue;
  if (config.coreLogic.order === 'continueFromActive') {
    const active = snapshot.leaves.find((leaf) => leaf.active);
    const activeIndex = active?.index ?? Number.NEGATIVE_INFINITY;
    const pending = pendingVideos(snapshot, config);
    queue = [
      ...pending.filter((leaf) => leaf.index >= activeIndex),
      ...pending.filter((leaf) => leaf.index < activeIndex),
    ];
  } else {
    queue = pendingVideos(snapshot, config);
  }
  const unique = [...new Map(queue.map((leaf) => [leaf.index, leaf])).values()];
  if (onlyIndex !== undefined && onlyIndex !== null) {
    return unique.filter((leaf) => leaf.index === Number(onlyIndex));
  }
  return unique;
}

export function findLeaf(snapshot, target) {
  const exact = snapshot.leaves.find((leaf) => leaf.index === target.index && leaf.title === target.title);
  if (exact) return exact;
  const byTitle = snapshot.leaves.filter((leaf) => leaf.title === target.title && leaf.tag === target.tag);
  return byTitle.length === 1 ? byTitle[0] : undefined;
}

export function inventoryStats(snapshot, config) {
  const total = snapshot.leaves.length;
  const done = snapshot.leaves.filter((leaf) => leaf.completed).length;
  const pendingVideosCount = pendingVideos(snapshot, config).length;
  const videoCount = snapshot.leaves.filter((leaf) => leaf.tag === config.coreLogic.videoTypeText).length;
  const nonVideoPending = snapshot.leaves.filter(
    (leaf) => !leaf.completed && leaf.tag !== config.coreLogic.videoTypeText,
  );
  return { total, done, pendingVideos: pendingVideosCount, videoCount, pendingNonVideo: nonVideoPending.length };
}

export function isCompleted(snapshot, target) {
  return Boolean(findLeaf(snapshot, target)?.completed);
}

export function pendingBrief(leaves) {
  return leaves.map(({ index, title }) => ({ index, title }));
}

export { clean };
