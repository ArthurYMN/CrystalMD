export interface OutlineHeadingItem {
  index: number;
  level: number;
  text: string;
  lineIndex?: number;
  charOffset?: number;
}

export interface OutlineTreeNode {
  item: OutlineHeadingItem;
  key: string;
  children: OutlineTreeNode[];
  descendantCount: number;
}

export interface OutlineTreeResult {
  roots: OutlineTreeNode[];
  allNodes: OutlineTreeNode[];
  collapsibleNodes: OutlineTreeNode[];
  collapsibleKeys: string[];
  parentLevels: number[];
}

export function buildOutlineTree(items: OutlineHeadingItem[]): OutlineTreeResult {
  const roots: OutlineTreeNode[] = [];
  const allNodes: OutlineTreeNode[] = [];
  const stack: OutlineTreeNode[] = [];
  const siblingCounts = new Map<string, number>();

  for (const item of items) {
    while (stack.length > 0 && stack[stack.length - 1].item.level >= item.level) {
      stack.pop();
    }
    const parent = stack[stack.length - 1] ?? null;
    const parentPath = parent ? parent.key : 'root';
    const baseSegment = `h${item.level}:${item.text}`;
    const dupLookup = `${parentPath}::${baseSegment}`;
    const occurrence = (siblingCounts.get(dupLookup) ?? 0) + 1;
    siblingCounts.set(dupLookup, occurrence);

    const node: OutlineTreeNode = {
      item,
      key: `${parentPath}/${baseSegment}#${occurrence}`,
      children: [],
      descendantCount: 0,
    };

    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
    allNodes.push(node);
    stack.push(node);
  }

  const computeDescendants = (node: OutlineTreeNode): number => {
    let total = 0;
    for (const child of node.children) {
      total += 1 + computeDescendants(child);
    }
    node.descendantCount = total;
    return total;
  };
  for (const root of roots) {
    computeDescendants(root);
  }

  const collapsibleNodes = allNodes.filter((n) => n.children.length > 0);
  const collapsibleKeys = collapsibleNodes.map((n) => n.key);
  const parentLevels = Array.from(new Set(collapsibleNodes.map((n) => n.item.level))).sort((a, b) => a - b);

  return {
    roots,
    allNodes,
    collapsibleNodes,
    collapsibleKeys,
    parentLevels,
  };
}

export function getCollapsedKeysForMaxLevel(nodes: OutlineTreeNode[], maxVisibleLevel: number): Set<string> {
  const collapsed = new Set<string>();
  for (const node of nodes) {
    if (node.children.length > 0 && node.item.level >= maxVisibleLevel) {
      collapsed.add(node.key);
    }
  }
  return collapsed;
}

export function detectActiveFoldLevel(
  collapsibleNodes: OutlineTreeNode[],
  parentLevels: number[],
  collapsedKeys: Set<string>
): number | 'all' | null {
  if (collapsibleNodes.length === 0) return null;
  if (collapsedKeys.size === 0 || collapsibleNodes.every((n) => !collapsedKeys.has(n.key))) {
    return 'all';
  }
  for (const lvl of parentLevels) {
    const matches = collapsibleNodes.every((n) => collapsedKeys.has(n.key) === (n.item.level >= lvl));
    if (matches) return lvl;
  }
  return null;
}
