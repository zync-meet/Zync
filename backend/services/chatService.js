/**
 * Chat between two people, in groups and in projects.
 *
 * Ids: `<uid>_<uid>` for two people, `group:<id>` and `project:<id>` for more.
 * Every function takes the uid of the person who asks and checks what they may
 * see, so routes and sockets need no checks of their own.
 */
const mongoose = require('mongoose');
const Chat = require('../models/Chat');
const ChatState = require('../models/ChatState');
const Message = require('../models/Message');
const Project = require('../models/Project');
const User = require('../models/User');
const files = require('./chatFiles');
const { notify, markGroupRead } = require('./notificationService');
const { describePeople, relatedUids } = require('./peopleService');
const { socketsIn } = require('../sockets/cluster');
const { emitToProjectMembers } = require('../utils/projectBroadcast');
const { invalidateProjectCache } = require('../utils/projectCache');
const { RequestError } = require('../utils/requestError');
const { escapeRegExp } = require('../utils/regexUtils');

const MAX_TEXT = 10000;
const MAX_NAME = 80;
const MAX_MEMBERS = 100;
const PAGE = 50;
const MAX_REACTIONS = 20;
const TYPES = ['text', 'image', 'file', 'project-invite', 'request'];

let namespace = null;
const attach = (chatNamespace) => {
  namespace = chatNamespace;
};
const emit = (uids, event, data) => {
  if (namespace && uids.length) namespace.to([...new Set(uids)]).emit(event, data);
};
/** Works across servers, because every connection joins a room named after its person. */
const isOnline = async (uid) => Boolean(namespace) && (await socketsIn(namespace, uid)).length > 0;

const directId = (a, b) => [a, b].sort().join('_');
const toClient = ({ _id, __v, ...message }) => ({ ...message, id: String(_id) });
const notFound = () => new RequestError(404, 'Chat not found');

/** The chat with the uids of everyone in it, or an error when this person is not in it. */
const openChat = async (uid, chatId) => {
  if (typeof chatId !== 'string' || chatId.length > 300) throw notFound();
  const [, type, id] = /^(group|project):([a-f0-9]{24})$/.exec(chatId) || [];

  if (type === 'group') {
    const chat = await Chat.findById(id).lean();
    if (!chat?.members.includes(uid)) throw notFound();
    return { chatId, type, name: chat.name, members: chat.members, ownerId: chat.ownerId, id };
  }
  if (type === 'project') {
    const project = await Project.findById(id).select('name ownerUid team').lean();
    const members = project ? [...new Set([project.ownerUid, ...(project.team || [])])] : [];
    if (!members.includes(uid)) throw notFound();
    return { chatId, type, name: project.name, members, ownerId: project.ownerUid, id };
  }

  const other = chatId.startsWith(`${uid}_`)
    ? chatId.slice(uid.length + 1)
    : chatId.endsWith(`_${uid}`)
      ? chatId.slice(0, -uid.length - 1)
      : '';
  if (!other || other === uid || directId(uid, other) !== chatId) throw notFound();
  return { chatId, type: 'direct', name: null, members: [uid, other], other };
};

const stateOf = (uid, chatId) => ChatState.findOne({ userId: uid, chatId }).lean();

/** Messages of one chat that this person can still see. */
const visible = (chatId, state) => ({
  chatId,
  ...(state?.clearedAt ? { createdAt: { $gt: state.clearedAt } } : {}),
});

const history = async (uid, chatId, { before, limit } = {}) => {
  await openChat(uid, chatId);
  const filter = visible(chatId, await stateOf(uid, chatId));
  if (before) {
    if (!mongoose.isValidObjectId(before)) throw new RequestError(400, 'Invalid message');
    filter._id = { $lt: new mongoose.Types.ObjectId(String(before)) };
  }
  const size = Math.min(Math.max(parseInt(limit, 10) || PAGE, 1), 200);
  const messages = await Message.find(filter).sort({ _id: -1 }).limit(size).lean();
  return messages.reverse().map(toClient);
};

/** Group and project chats of a person. */
const roomsOf = async (uid) => {
  const [groups, projects] = await Promise.all([
    Chat.find({ members: uid, type: 'group' }).lean(),
    Project.find({ $or: [{ ownerUid: uid }, { team: uid }] }).select('name ownerUid team').lean(),
  ]);
  return [
    ...groups.map((chat) => ({
      id: `group:${chat._id}`, type: 'group', name: chat.name, ownerId: chat.ownerId, members: chat.members, createdAt: chat.createdAt,
    })),
    ...projects
      .map((project) => ({
        id: `project:${project._id}`,
        type: 'project',
        name: project.name,
        ownerId: project.ownerUid,
        members: [...new Set([project.ownerUid, ...(project.team || [])])],
      }))
      .filter((room) => room.members.length > 1),
  ];
};

const listChats = async (uid) => {
  const [rooms, states] = await Promise.all([roomsOf(uid), ChatState.find({ userId: uid }).lean()]);
  const stateFor = new Map(states.map((state) => [state.chatId, state]));

  const [lastDirect, unreadDirect] = await Promise.all([
    Message.aggregate([
      { $match: { receiverId: { $ne: null }, $or: [{ senderId: uid }, { receiverId: uid }] } },
      { $sort: { createdAt: -1 } },
      { $group: { _id: '$chatId', message: { $first: '$$ROOT' } } },
    ]),
    Message.aggregate([
      { $match: { receiverId: uid, seen: false, deletedAt: null } },
      { $group: { _id: '$chatId', count: { $sum: 1 } } },
    ]),
  ]);
  const unreadBy = new Map(unreadDirect.map((row) => [row._id, row.count]));

  const roomRows = await Promise.all(
    rooms.map(async (room) => {
      const state = stateFor.get(room.id);
      const since = Math.max(+(state?.readAt || 0), +(state?.clearedAt || 0));
      const [last, unread] = await Promise.all([
        Message.findOne(visible(room.id, state)).sort({ createdAt: -1 }).lean(),
        Message.countDocuments({
          chatId: room.id,
          senderId: { $ne: uid },
          deletedAt: null,
          ...(since ? { createdAt: { $gt: new Date(since) } } : {}),
        }),
      ]);
      return { ...room, lastMessage: last && toClient(last), unread };
    })
  );
  const directRows = lastDirect
    .filter(({ _id, message }) => !(stateFor.get(_id)?.clearedAt >= message.createdAt))
    .map(({ _id, message }) => ({
      id: _id,
      type: 'direct',
      members: [uid, message.senderId === uid ? message.receiverId : message.senderId],
      lastMessage: toClient(message),
      unread: unreadBy.get(_id) || 0,
    }));

  const all = [...roomRows, ...directRows];
  const people = await describePeople([...new Set(all.flatMap((chat) => chat.members))]);
  const personFor = new Map(people.map((person) => [person.uid, person]));
  const when = (chat) => +new Date(chat.lastMessage?.createdAt || chat.createdAt || 0);
  return all
    .sort((a, b) => when(b) - when(a))
    .map(({ createdAt, ...chat }) => ({ ...chat, members: chat.members.map((member) => personFor.get(member)) }));
};

/** Someone may write to people they know, or answer someone who wrote to them. */
const checkMayWriteTo = async (uid, chat, type) => {
  const receiver = await User.findOne({ uid: chat.other }).select('chatRequests').lean();
  if (!receiver) throw new RequestError(404, 'This person no longer uses Zync');
  if ((await relatedUids(uid)).has(chat.other)) return;
  if (await Message.exists({ chatId: chat.chatId, senderId: chat.other })) return;
  const asked = Array.isArray(receiver.chatRequests)
    && receiver.chatRequests.some((entry) => entry.senderId === uid && entry.status === 'pending');
  if (type === 'request' && asked) return;
  throw new RequestError(403, 'Send this person a chat request first');
};

const cleanText = (text) => {
  if (text == null) return '';
  if (typeof text !== 'string' || text.length > MAX_TEXT) throw new RequestError(400, 'This message is too long');
  return text.trim() ? text : '';
};

const preview = (message) => (message.deletedAt ? 'Deleted message' : message.text || message.fileName || 'File').slice(0, 200);

const announce = async (chat, message) => {
  const others = chat.members.filter((member) => member !== message.senderId);
  const online = new Set((await Promise.all(others.map(async (uid) => (await isOnline(uid)) && uid))).filter(Boolean));
  const direct = chat.type === 'direct';
  await notify({
    userIds: others,
    type: 'chat',
    title: direct ? message.senderName : `${message.senderName} in ${chat.name}`,
    body: message.text || message.fileName || 'Sent a file',
    link: direct
      ? `/dashboard/chat?with=${encodeURIComponent(message.senderId)}`
      : `/dashboard/chat?chat=${encodeURIComponent(chat.chatId)}`,
    actorId: message.senderId,
    groupKey: groupKeyFor(chat, message.senderId),
    push: (uid) => !online.has(uid),
  });
};
const groupKeyFor = (chat, senderId) => `chat:${chat.type === 'direct' ? senderId : chat.chatId}`;

/** The `$type` looks superfluous, but without it MongoDB reads all messages of this person instead of the index. */
const sentBefore = (senderId, clientId) => ({ senderId, clientId: { $eq: clientId, $type: 'string' } });

const send = async (senderUid, id, input = {}) => {
  const chat = await openChat(senderUid, id);
  const uid = String(senderUid);
  const chatId = String(id);
  const type = input.type || 'text';
  if (!TYPES.includes(type)) throw new RequestError(400, 'Invalid message');
  if (chat.type === 'direct') await checkMayWriteTo(uid, chat, type);

  const clientId = typeof input.clientId === 'string' && /^[\w-]{8,64}$/.test(input.clientId) ? String(input.clientId) : undefined;
  const earlier = clientId && (await Message.findOne(sentBefore(uid, clientId)).lean());
  if (earlier) return toClient(earlier);

  const text = cleanText(input.text);
  const file = ['image', 'file'].includes(type) ? await files.attach(input.fileUrl, uid, chatId) : null;
  if (!text && !file && type !== 'project-invite') throw new RequestError(400, 'Write a message first');

  let replyTo;
  if (input.replyTo) {
    const original = mongoose.isValidObjectId(input.replyTo)
      && (await Message.findOne({ _id: String(input.replyTo), chatId, deletedAt: null }).lean());
    if (original) {
      replyTo = { id: String(original._id), senderId: original.senderId, senderName: original.senderName, text: preview(original) };
    }
  }
  const project = type === 'project-invite' && mongoose.isValidObjectId(input.projectId)
    ? await Project.findOne({ _id: String(input.projectId), ownerUid: uid }).select('name ownerUid').lean()
    : null;
  if (type === 'project-invite' && !project) throw new RequestError(403, 'Only the owner of a project can invite people to it');

  const sender = await User.findOne({ uid }).select('displayName email photoURL').lean();
  const delivered = chat.type === 'direct' && (await isOnline(chat.other));
  let message;
  try {
    message = (await Message.create({
      chatId,
      clientId,
      text: text || null,
      senderId: uid,
      senderName: sender?.displayName || sender?.email || 'User',
      senderPhotoURL: sender?.photoURL || null,
      receiverId: chat.other || null,
      type,
      ...(file ? { fileUrl: file.url, fileName: file.name, fileSize: file.size } : {}),
      ...(project ? { projectId: String(project._id), projectName: project.name, projectOwnerId: project.ownerUid } : {}),
      replyTo,
      delivered,
      deliveredAt: delivered ? new Date() : null,
    })).toObject();
  } catch (error) {
    // The same message arrived twice at the same moment.
    if (error.code !== 11000) throw error;
    return toClient(await Message.findOne(sentBefore(uid, clientId)).lean());
  }

  const result = toClient(message);
  emit(chat.members, 'new-message', result);
  announce(chat, result).catch((error) => console.error('[Chat] Could not notify:', error));
  return result;
};

/** A message this person can see, with its chat. */
const openMessage = async (uid, messageId) => {
  const message = mongoose.isValidObjectId(messageId) && (await Message.findById(String(messageId)).lean());
  if (!message) throw new RequestError(404, 'Message not found');
  return { message, chat: await openChat(uid, message.chatId) };
};

const change = async (chat, messageId, update, filter = {}) => {
  const message = await Message.findOneAndUpdate({ _id: messageId, deletedAt: null, ...filter }, update, {
    returnDocument: 'after',
    lean: true,
  });
  if (!message) return null;
  const result = toClient(message);
  emit(chat.members, 'message-changed', result);
  return result;
};

const edit = async (uid, messageId, text) => {
  const { message, chat } = await openMessage(uid, messageId);
  if (message.senderId !== uid) throw new RequestError(403, 'You can only edit your own messages');
  const next = cleanText(text);
  if (!next) throw new RequestError(400, 'Write a message first');
  const changed = await change(chat, message._id, { $set: { text: next, editedAt: new Date() } });
  if (!changed) throw new RequestError(409, 'This message was deleted');
  return changed;
};

const remove = async (uid, messageId) => {
  const { message, chat } = await openMessage(uid, messageId);
  if (message.senderId !== uid && !(chat.type !== 'direct' && chat.ownerId === uid)) {
    throw new RequestError(403, 'You can only delete your own messages');
  }
  if (message.fileUrl) await files.remove(message.fileUrl);
  const changed = await change(chat, message._id, {
    $set: { deletedAt: new Date(), text: null, fileUrl: null, fileName: null, fileSize: null, reactions: [], editedAt: null },
    $unset: { replyTo: 1 },
  });
  // Quotes of the message must not keep its text.
  await Message.updateMany({ chatId: message.chatId, 'replyTo.id': String(message._id) }, { $set: { 'replyTo.text': 'Deleted message' } });
  return changed || toClient(message);
};

const react = async (uid, messageId, emoji) => {
  if (typeof emoji !== 'string' || !/^\p{Extended_Pictographic}[\p{Emoji}\u200d\ufe0f]*$/u.test(emoji) || emoji.length > 24) {
    throw new RequestError(400, 'Choose an emoji');
  }
  const { message, chat } = await openMessage(uid, messageId);
  const current = (message.reactions || []).find((reaction) => reaction.emoji === emoji);
  let changed;
  if (current?.users.includes(uid)) {
    await Message.updateOne({ _id: message._id, 'reactions.emoji': emoji }, { $pull: { 'reactions.$.users': uid } });
    changed = await change(chat, message._id, { $pull: { reactions: { users: { $size: 0 } } } });
  } else {
    const join = () => change(chat, message._id, { $addToSet: { 'reactions.$.users': uid } }, { 'reactions.emoji': emoji });
    changed = await join();
    if (!changed) {
      if ((message.reactions || []).length >= MAX_REACTIONS) throw new RequestError(400, 'This message has enough reactions');
      changed =
        (await change(chat, message._id, { $push: { reactions: { emoji, users: [uid] } } }, { 'reactions.emoji': { $ne: emoji } })) ||
        (await join()); // somebody else added the same one just now
    }
  }
  if (!changed) throw new RequestError(409, 'This message was deleted');
  return changed;
};

const markRead = async (uid, chatId) => {
  const chat = await openChat(uid, chatId);
  const now = new Date();
  await ChatState.updateOne({ userId: uid, chatId }, { $set: { readAt: now } }, { upsert: true });
  if (chat.type === 'direct') {
    const unseen = await Message.find({ chatId, receiverId: uid, seen: false }).select('_id').limit(1000).lean();
    if (unseen.length) {
      const ids = unseen.map((message) => message._id);
      await Message.updateMany({ _id: { $in: ids } }, { $set: { seen: true, seenAt: now } });
      emit([chat.other], 'message-seen', { messageIds: ids.map(String) });
    }
  }
  emit([uid], 'chat-read', { chatId });
  await markGroupRead(uid, groupKeyFor(chat, chat.other));
};

/** Hides the messages so far for this person only. The others keep theirs. */
const clear = async (uid, chatId) => {
  await markRead(uid, chatId);
  await ChatState.updateOne({ userId: uid, chatId }, { $set: { clearedAt: new Date() } }, { upsert: true });
  emit([uid], 'messages-cleared', { chatId });
};

const search = async (uid, query, chatId) => {
  const text = typeof query === 'string' ? query.trim().slice(0, 100) : '';
  if (text.length < 2) return [];
  if (chatId) await openChat(uid, chatId);
  const scope = chatId
    ? { chatId }
    : {
        $or: [
          { chatId: { $in: (await roomsOf(uid)).map((room) => room.id) } },
          { senderId: uid, receiverId: { $ne: null } },
          { receiverId: uid },
        ],
      };
  const words = { $regex: escapeRegExp(text), $options: 'i' };
  const found = await Message.find({ $and: [scope, { $or: [{ text: words }, { fileName: words }] }], deletedAt: null })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
  const states = await ChatState.find({ userId: uid, clearedAt: { $ne: null } }).lean();
  const clearedAt = new Map(states.map((state) => [state.chatId, state.clearedAt]));
  return found.filter((message) => !(clearedAt.get(message.chatId) >= message.createdAt)).map(toClient);
};

/**
 * Accepts an invitation to a project. It works once, so somebody who is removed
 * later cannot come back with an old invitation.
 */
const joinProject = async (uid, messageId) => {
  const { message, chat } = await openMessage(uid, messageId);
  if (message.type !== 'project-invite' || message.receiverId !== uid) throw new RequestError(400, 'This is not an invitation for you');
  if (message.inviteUsedAt) throw new RequestError(409, 'This invitation was already used');
  const project = await Project.findOneAndUpdate(
    { _id: message.projectId, ownerUid: message.senderId },
    { $addToSet: { team: uid } },
    { returnDocument: 'after' }
  ).lean();
  if (!project) throw new RequestError(404, 'This project no longer exists');
  await change(chat, message._id, { $set: { inviteUsedAt: new Date() } });
  invalidateProjectCache(project);
  emit([project.ownerUid, ...project.team], 'chats-changed', {});
  emitToProjectMembers(namespace?.server, project, 'projectUpdate', { projectId: String(project._id) });
  return { projectId: String(project._id) };
};

/** The newest photos and files of a chat. */
const sharedFiles = async (uid, chatId) => {
  await openChat(uid, chatId);
  const messages = await Message.find({ ...visible(chatId, await stateOf(uid, chatId)), type: { $in: ['image', 'file'] }, deletedAt: null })
    .sort({ _id: -1 })
    .limit(60)
    .lean();
  return messages.map(toClient);
};

const unreadCount = async (uid) => (await listChats(uid)).reduce((sum, chat) => sum + chat.unread, 0);

// Groups

const cleanName = (name) => {
  const text = typeof name === 'string' ? name.trim() : '';
  if (!text || text.length > MAX_NAME) throw new RequestError(400, `Give the group a name of up to ${MAX_NAME} characters`);
  return text;
};

/** Only people this person already knows can be added to a group. */
const cleanMembers = async (uid, uids) => {
  if (!Array.isArray(uids) || uids.some((member) => typeof member !== 'string')) throw new RequestError(400, 'Choose people first');
  const wanted = [...new Set(uids)].filter((member) => member !== uid);
  const known = await relatedUids(uid);
  if (wanted.some((member) => !known.has(member))) throw new RequestError(403, 'You can only add people you already work with');
  return User.distinct('uid', { uid: { $in: wanted } });
};

const nameOf = async (uid) => (await describePeople([uid]))[0].name;

const tellAdded = async (uid, chat, uids) =>
  notify({
    userIds: uids,
    type: 'chat',
    title: `${await nameOf(uid)} added you to ${chat.name}`,
    link: `/dashboard/chat?chat=${encodeURIComponent(`group:${chat._id}`)}`,
    actorId: uid,
  });

const createGroup = async (uid, { name, members } = {}) => {
  const title = cleanName(name);
  const others = await cleanMembers(uid, members);
  if (!others.length) throw new RequestError(400, 'Choose at least one person');
  if (others.length >= MAX_MEMBERS) throw new RequestError(400, `A group can have up to ${MAX_MEMBERS} people`);
  const chat = await Chat.create({ type: 'group', name: title, ownerId: uid, members: [uid, ...others] });
  emit(chat.members, 'chats-changed', {});
  tellAdded(uid, chat, others).catch(() => {});
  return { id: `group:${chat._id}` };
};

const openGroup = async (uid, chatId) => {
  const chat = await openChat(uid, chatId);
  if (chat.type !== 'group') throw new RequestError(400, 'Only groups can be changed');
  return chat;
};

const renameGroup = async (uid, chatId, name) => {
  const chat = await openGroup(uid, chatId);
  await Chat.updateOne({ _id: chat.id }, { $set: { name: cleanName(name) } });
  emit(chat.members, 'chats-changed', {});
};

const addMembers = async (uid, chatId, uids) => {
  const chat = await openGroup(uid, chatId);
  const added = (await cleanMembers(uid, uids)).filter((member) => !chat.members.includes(member));
  if (chat.members.length + added.length > MAX_MEMBERS) throw new RequestError(400, `A group can have up to ${MAX_MEMBERS} people`);
  await Chat.updateOne({ _id: chat.id }, { $addToSet: { members: { $each: added } } });
  emit([...chat.members, ...added], 'chats-changed', {});
  tellAdded(uid, { _id: chat.id, name: chat.name }, added).catch(() => {});
};

const deleteMessagesOf = async (chatIds) => {
  if (!chatIds.length) return;
  await files.removeOfChats(chatIds);
  await Message.deleteMany({ chatId: { $in: chatIds } });
  await ChatState.deleteMany({ chatId: { $in: chatIds } });
};

/** Takes someone out of a group. The next person becomes the owner; an empty group is deleted. */
const dropMember = async (chat, member) => {
  const left = chat.members.filter((other) => other !== member);
  if (!left.length) {
    await deleteMessagesOf([chat.chatId]);
    await Chat.deleteOne({ _id: chat.id });
    return;
  }
  await Chat.updateOne(
    { _id: chat.id },
    { $pull: { members: member }, ...(chat.ownerId === member ? { $set: { ownerId: left[0] } } : {}) }
  );
  await ChatState.deleteOne({ chatId: chat.chatId, userId: member });
};

const removeMember = async (uid, chatId, member) => {
  const chat = await openGroup(uid, chatId);
  if (member !== uid && chat.ownerId !== uid) throw new RequestError(403, 'Only the owner of the group can remove people');
  if (!chat.members.includes(member)) throw new RequestError(404, 'This person is not in the group');
  await dropMember(chat, member);
  emit(chat.members, 'chats-changed', { left: member === uid ? undefined : member });
};

/** Everything a deleted account leaves in chats: direct chats go, words in groups stay without a name. */
const forgetPerson = async (uid) => {
  const direct = await Message.distinct('chatId', { receiverId: { $ne: null }, $or: [{ senderId: uid }, { receiverId: uid }] });
  await deleteMessagesOf(direct);
  for (const group of await Chat.find({ members: uid }).lean()) {
    await dropMember({ chatId: `group:${group._id}`, id: group._id, members: group.members, ownerId: group.ownerId }, uid);
    emit(group.members, 'chats-changed', {});
  }
  await Message.updateMany({ senderId: uid }, { $set: { senderName: 'Former member', senderPhotoURL: null } });
  await Message.updateMany({ 'replyTo.senderId': uid }, { $set: { 'replyTo.senderName': 'Former member' } });
  await Message.updateMany({ 'reactions.users': uid }, { $pull: { 'reactions.$[].users': uid } });
  await Message.updateMany({ 'reactions.users': { $size: 0 } }, { $pull: { reactions: { users: { $size: 0 } } } });
  await ChatState.deleteMany({ userId: uid });
};

module.exports = {
  addMembers,
  attach,
  clear,
  createGroup,
  deleteMessagesOf,
  directId,
  edit,
  emit,
  forgetPerson,
  history,
  joinProject,
  listChats,
  markRead,
  openChat,
  react,
  remove,
  removeMember,
  renameGroup,
  search,
  send,
  sharedFiles,
  unreadCount,
};
