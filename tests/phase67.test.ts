import test from "node:test";
import assert from "node:assert/strict";
import {
  directConversationId,
  directConversationName,
  directMessageVisibleTo,
  parseDirectConversationId,
} from "../src/lib/direct-message.ts";

test("私聊会话 id 约定：dm:<peerId>，可反解且拒绝非法 id", () => {
  const peerId = "11111111-2222-3333-4444-555555555555";
  const id = directConversationId(peerId);
  assert.equal(id, `dm:${peerId}`);
  assert.equal(parseDirectConversationId(id), peerId);
  assert.equal(parseDirectConversationId(peerId), null);
  assert.equal(parseDirectConversationId("dm:not-a-uuid"), null);
  assert.equal(parseDirectConversationId("dm:"), null);
});

test("私聊会话名称：与 XXX 的私聊，空名称回落到邻居", () => {
  assert.equal(directConversationName("王阿姨"), "与 王阿姨 的私聊");
  assert.equal(directConversationName("  "), "与 邻居 的私聊");
});

test("私聊只双方可见：第三方、跨社区、自己发给自己、空内容都被过滤", () => {
  const community = "yangguang";
  const me = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  const peer = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
  const stranger = "cccccccc-cccc-cccc-cccc-cccccccccccc";

  const fromMe = {
    community_id: community,
    from_id: me,
    to_id: peer,
    from_name: "我",
    to_name: "王阿姨",
    body: "明早十点楼下聊？",
  };
  const fromPeer = { ...fromMe, from_id: peer, to_id: me, from_name: "王阿姨", to_name: "我", body: "好的" };

  assert.equal(directMessageVisibleTo(fromMe, me, peer, community), true);
  assert.equal(directMessageVisibleTo(fromPeer, me, peer, community), true);
  // 第三方查看同一对会话：不可见
  assert.equal(directMessageVisibleTo(fromMe, stranger, peer, community), false);
  // 跨社区不可见
  assert.equal(directMessageVisibleTo({ ...fromMe, community_id: "other" }, me, peer, community), false);
  // 自己给自己不可见
  assert.equal(directMessageVisibleTo({ ...fromMe, to_id: me }, me, me, community), false);
  // 空内容不可见
  assert.equal(directMessageVisibleTo({ ...fromMe, body: "   " }, me, peer, community), false);
  // 查询另一个 peer 时，原会话不可见
  assert.equal(directMessageVisibleTo(fromMe, me, stranger, community), false);
});
