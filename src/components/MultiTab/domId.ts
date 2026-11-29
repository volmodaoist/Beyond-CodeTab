/** 将组标识转为可用于 DOM id 的短字符串，不用作笔记中的持久引用。 */
export function safeId(value: string): string {
  // DOM id 不能直接使用可能含空格、中文和路径分隔符的 sourcePath。
  // FNV-1a 在这里不承担安全用途，只生成稳定且短的元素 id。
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}
