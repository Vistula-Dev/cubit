// c9e44bfeb377ee34d5af88133a635786496a3197
"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.activeTabId = activeTabId;
exports.closeTab = closeTab;
exports.contentKey = contentKey;
exports.emptyWorkbench = void 0;
exports.focusTab = focusTab;
exports.moveTab = moveTab;
exports.openTab = openTab;
exports.pruneWorkbench = pruneWorkbench;
exports.restoreWorkbench = restoreWorkbench;
exports.selectAdjacentTab = selectAdjacentTab;
exports.updateLayout = updateLayout;
exports.workbenchGroups = workbenchGroups;
var _zod = require("zod");
var _windowState = require("./windowState.ts");
const tabContentSchema = _zod.z.discriminatedUnion('kind', [_zod.z.object({
  kind: _zod.z.literal('inbox')
}), _zod.z.object({
  kind: _zod.z.enum(['idea', 'ideas', 'project', 'projectEditor', 'workItem', 'supporting']),
  entityId: _zod.z.string()
}), _zod.z.object({
  kind: _zod.z.literal('conversation'),
  entityId: _zod.z.string().nullable(),
  projectId: _zod.z.string().nullable()
})]);
const emptyWorkbench = exports.emptyWorkbench = {
  tabs: [],
  layout: {
    kind: 'group',
    id: 'main',
    activeId: null
  },
  activeGroupId: 'main'
};
function workbenchGroups(layout) {
  return layout.kind === 'group' ? [layout] : [...workbenchGroups(layout.first), ...workbenchGroups(layout.second)];
}
function activeTabId(session) {
  var _workbenchGroups$find, _workbenchGroups$find2;
  return (_workbenchGroups$find = (_workbenchGroups$find2 = workbenchGroups(session.layout).find(({
    id
  }) => id === session.activeGroupId)) === null || _workbenchGroups$find2 === void 0 ? void 0 : _workbenchGroups$find2.activeId) !== null && _workbenchGroups$find !== void 0 ? _workbenchGroups$find : null;
}
function updateLayout(layout, id, update) {
  if (layout.id === id) return update(layout);
  return layout.kind === 'group' ? layout : {
    ...layout,
    first: updateLayout(layout.first, id, update),
    second: updateLayout(layout.second, id, update)
  };
}
function focusTab(session, id) {
  const tab = session.tabs.find(tab => tab.id === id);
  if (!tab) return session;
  return {
    ...session,
    activeGroupId: tab.groupId,
    ...(session.maximizedGroupId && session.maximizedGroupId !== tab.groupId ? {
      maximizedGroupId: tab.groupId
    } : {}),
    layout: updateLayout(session.layout, tab.groupId, node => ({
      ...node,
      activeId: id
    }))
  };
}
function pruneWorkbench(session) {
  var _prune;
  const prune = node => {
    if (node.kind === 'group') {
      var _tabs$0$id, _tabs$;
      const tabs = session.tabs.filter(({
        groupId
      }) => groupId === node.id);
      return tabs.length || node.keepEmpty ? {
        ...node,
        activeId: tabs.some(({
          id
        }) => id === node.activeId) ? node.activeId : (_tabs$0$id = (_tabs$ = tabs[0]) === null || _tabs$ === void 0 ? void 0 : _tabs$.id) !== null && _tabs$0$id !== void 0 ? _tabs$0$id : null
      } : null;
    }
    const first = prune(node.first);
    const second = prune(node.second);
    return first && second ? {
      ...node,
      first,
      second
    } : first !== null && first !== void 0 ? first : second;
  };
  const layout = (_prune = prune(session.layout)) !== null && _prune !== void 0 ? _prune : emptyWorkbench.layout;
  const groups = workbenchGroups(layout);
  return {
    ...session,
    layout,
    ...(session.maximizedGroupId && !groups.some(({
      id
    }) => id === session.maximizedGroupId) ? {
      maximizedGroupId: undefined
    } : {}),
    activeGroupId: groups.some(({
      id
    }) => id === session.activeGroupId) ? session.activeGroupId : groups[0].id
  };
}
function contentKey(content) {
  var _content$entityId;
  return content.kind === 'inbox' ? 'inbox' : content.kind === 'conversation' ? `conversation:${(_content$entityId = content.entityId) !== null && _content$entityId !== void 0 ? _content$entityId : `new:${content.projectId}`}` : `${content.kind}:${content.entityId}`;
}

/** The group for a new tab, which is split off when every group is locked. */
function unlockedGroup(session, id) {
  var _groups$find;
  const {
    layout,
    activeGroupId
  } = session;
  const groups = workbenchGroups(layout);
  if (!((_groups$find = groups.find(group => group.id === activeGroupId)) !== null && _groups$find !== void 0 && _groups$find.locked)) return {
    layout,
    groupId: activeGroupId
  };
  const unlocked = groups.find(group => !group.locked);
  if (unlocked) return {
    layout,
    groupId: unlocked.id
  };
  const groupId = `${id}-group`;
  return {
    groupId,
    layout: {
      kind: 'split',
      id: `${id}-split`,
      direction: 'horizontal',
      ratio: 0.5,
      first: layout,
      second: {
        kind: 'group',
        id: groupId,
        activeId: null
      }
    }
  };
}

/** Shows content in the active group, in its open tab or in a new one with the given id. */
function openTab(current, content, newId, {
  permanent = false,
  sourceId,
  keep
} = {}) {
  var _session$tabs$find;
  const {
    layout,
    groupId
  } = unlockedGroup(current, newId);
  const session = {
    ...current,
    layout,
    tabs: current.tabs.map(tab => tab.id === sourceId ? {
      ...tab,
      temporary: false
    } : tab)
  };
  const existing = (_session$tabs$find = session.tabs.find(tab => tab.groupId === groupId && contentKey(tab.content) === contentKey(content))) !== null && _session$tabs$find !== void 0 ? _session$tabs$find : session.tabs.find(tab => contentKey(tab.content) === contentKey(content));
  if (existing) return focusTab({
    ...session,
    tabs: session.tabs.map(tab => tab.id === existing.id && permanent ? {
      ...tab,
      temporary: false
    } : tab)
  }, existing.id);
  const tab = {
    id: newId,
    groupId,
    content,
    temporary: !permanent,
    values: {}
  };
  const temporary = session.tabs.findIndex(tab => tab.temporary && tab.groupId === groupId && !(keep !== null && keep !== void 0 && keep.has(tab.id)));
  const tabs = [...session.tabs];
  if (!permanent && temporary >= 0) tabs.splice(temporary, 1, tab);else tabs.push(tab);
  return pruneWorkbench(focusTab({
    ...session,
    tabs
  }, newId));
}

/** The layout once a tab leaves its group, where the next tab becomes active if it was. */
function activateNeighbour(session, leaving) {
  const siblings = session.tabs.filter(({
    groupId
  }) => groupId === leaving.groupId);
  const index = siblings.indexOf(leaving);
  const remaining = siblings.filter(tab => tab !== leaving);
  return updateLayout(session.layout, leaving.groupId, node => {
    var _remaining$Math$min$i, _remaining$Math$min;
    return node.kind === 'group' && node.activeId === leaving.id ? {
      ...node,
      activeId: (_remaining$Math$min$i = (_remaining$Math$min = remaining[Math.min(index, remaining.length - 1)]) === null || _remaining$Math$min === void 0 ? void 0 : _remaining$Math$min.id) !== null && _remaining$Math$min$i !== void 0 ? _remaining$Math$min$i : null
    } : node;
  });
}
function closeTab(session, id) {
  const tab = session.tabs.find(tab => tab.id === id);
  if (!tab) return session;
  return pruneWorkbench({
    ...session,
    tabs: session.tabs.filter(tab => tab.id !== id),
    ...(session.selectedIds ? {
      selectedIds: session.selectedIds.filter(selected => selected !== id)
    } : {}),
    layout: activateNeighbour(session, tab)
  });
}
function selectAdjacentTab(session, direction) {
  const tabs = session.tabs.filter(({
    groupId
  }) => groupId === session.activeGroupId);
  if (!tabs.length) return session;
  const index = tabs.findIndex(tab => tab.id === activeTabId(session));
  return focusTab(session, tabs[(index + direction + tabs.length) % tabs.length].id);
}
function splitGroup(layout, groupId, side, group) {
  const before = side === 'left' || side === 'top';
  return updateLayout(layout, groupId, node => ({
    kind: 'split',
    id: `${group.id}-split`,
    direction: side === 'left' || side === 'right' ? 'horizontal' : 'vertical',
    ratio: 0.5,
    first: before ? group : node,
    second: before ? node : group
  }));
}
function moveTab(session, id, {
  groupId,
  beforeId,
  side
}, newGroupId = crypto.randomUUID()) {
  const tab = session.tabs.find(tab => tab.id === id);
  if (!tab || !workbenchGroups(session.layout).some(({
    id
  }) => id === groupId) || beforeId === id) return session;
  const alone = session.tabs.filter(other => other.groupId === tab.groupId).length === 1;
  if (side && tab.groupId === groupId && alone) return session;
  const left = activateNeighbour(session, tab);
  const layout = side ? splitGroup(left, groupId, side, {
    kind: 'group',
    id: newGroupId,
    activeId: id
  }) : left;
  const targetId = side ? newGroupId : groupId;
  const tabs = session.tabs.filter(other => other !== tab);
  const index = beforeId ? tabs.findIndex(other => other.id === beforeId && other.groupId === targetId) : -1;
  tabs.splice(index < 0 ? tabs.length : index, 0, {
    ...tab,
    groupId: targetId,
    temporary: false
  });
  tabs.sort((first, second) => Number(!!second.pinned) - Number(!!first.pinned));
  return pruneWorkbench(focusTab({
    ...session,
    tabs,
    layout
  }, id));
}
const valuesSchema = _zod.z.record(_zod.z.string(), _zod.z.unknown());
const savedTabSchema = _zod.z.object({
  id: _zod.z.string(),
  groupId: _zod.z.string().catch(''),
  content: tabContentSchema,
  temporary: _zod.z.boolean().catch(false),
  pinned: _zod.z.literal(true).optional().catch(undefined),
  innerView: _zod.z.object({
    direction: _zod.z.enum(['horizontal', 'vertical']),
    values: valuesSchema
  }).optional().catch(undefined),
  values: valuesSchema.catch({})
});
const savedLayoutSchema = _zod.z.lazy(() => _zod.z.discriminatedUnion('kind', [_zod.z.object({
  kind: _zod.z.literal('group'),
  id: _zod.z.string(),
  activeId: _zod.z.string().nullable().catch(null),
  locked: _zod.z.boolean().optional(),
  keepEmpty: _zod.z.boolean().optional()
}), _zod.z.object({
  kind: _zod.z.literal('split'),
  id: _zod.z.string(),
  direction: _zod.z.enum(['horizontal', 'vertical']),
  ratio: _zod.z.number().catch(0.5).transform(ratio => Math.max(0.1, Math.min(0.9, ratio))),
  first: savedLayoutSchema,
  second: savedLayoutSchema
})]));
const savedSessionSchema = _zod.z.object({
  tabs: _zod.z.array(_zod.z.unknown()),
  layout: savedLayoutSchema.refine(layout => {
    const ids = layoutIds(layout);
    return new Set(ids).size === ids.length;
  }).nullable().catch(null),
  activeGroupId: _zod.z.string().optional().catch(undefined),
  closedTabs: _zod.z.array(_zod.z.unknown()).optional().catch(undefined),
  maximizedGroupId: _zod.z.string().optional().catch(undefined),
  innerFocusedId: _zod.z.string().optional().catch(undefined),
  windowState: _windowState.windowStateSchema.optional().catch(undefined)
});
function layoutIds(layout) {
  return layout.kind === 'group' ? [layout.id] : [layout.id, ...layoutIds(layout.first), ...layoutIds(layout.second)];
}

/** Keeps each valid tab once, in a known group, with at most one preview per group. */
function restoreTabs(saved, layout) {
  const groupIds = workbenchGroups(layout).map(({
    id
  }) => id);
  const ids = new Set();
  const previewGroups = new Set();
  return saved.flatMap(value => {
    const {
      success,
      data
    } = savedTabSchema.safeParse(value);
    if (!success || ids.has(data.id)) return [];
    ids.add(data.id);
    const groupId = groupIds.includes(data.groupId) ? data.groupId : groupIds[0];
    const temporary = data.temporary && !data.pinned && !previewGroups.has(groupId);
    if (temporary) previewGroups.add(groupId);
    return [{
      ...data,
      groupId,
      temporary
    }];
  });
}

/** Rebuilds a saved session, dropping only the parts that are damaged. */
function restoreWorkbench(value) {
  var _data$layout, _data$activeGroupId;
  const {
    success,
    data
  } = savedSessionSchema.safeParse(value);
  if (!success) return emptyWorkbench;
  const layout = (_data$layout = data.layout) !== null && _data$layout !== void 0 ? _data$layout : emptyWorkbench.layout;
  const groups = workbenchGroups(layout);
  const tabs = restoreTabs(data.tabs, layout);
  let session = pruneWorkbench({
    tabs,
    layout,
    activeGroupId: (_data$activeGroupId = data.activeGroupId) !== null && _data$activeGroupId !== void 0 ? _data$activeGroupId : groups[0].id
  });
  if (!data.layout && tabs.length) session = focusTab(session, tabs[0].id);
  if (data.closedTabs) session.closedTabs = restoreTabs(data.closedTabs.slice(-20), emptyWorkbench.layout);
  if (groups.some(({
    id
  }) => id === data.maximizedGroupId)) session.maximizedGroupId = data.maximizedGroupId;
  if (tabs.some(({
    id,
    innerView
  }) => innerView && id === data.innerFocusedId)) session.innerFocusedId = data.innerFocusedId;
  if (data.windowState) session.windowState = data.windowState;
  return session;
}
//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozLCJuYW1lcyI6WyJfem9kIiwicmVxdWlyZSIsIl93aW5kb3dTdGF0ZSIsInRhYkNvbnRlbnRTY2hlbWEiLCJ6IiwiZGlzY3JpbWluYXRlZFVuaW9uIiwib2JqZWN0Iiwia2luZCIsImxpdGVyYWwiLCJlbnVtIiwiZW50aXR5SWQiLCJzdHJpbmciLCJudWxsYWJsZSIsInByb2plY3RJZCIsImVtcHR5V29ya2JlbmNoIiwiZXhwb3J0cyIsInRhYnMiLCJsYXlvdXQiLCJpZCIsImFjdGl2ZUlkIiwiYWN0aXZlR3JvdXBJZCIsIndvcmtiZW5jaEdyb3VwcyIsImZpcnN0Iiwic2Vjb25kIiwiYWN0aXZlVGFiSWQiLCJzZXNzaW9uIiwiX3dvcmtiZW5jaEdyb3VwcyRmaW5kIiwiX3dvcmtiZW5jaEdyb3VwcyRmaW5kMiIsImZpbmQiLCJ1cGRhdGVMYXlvdXQiLCJ1cGRhdGUiLCJmb2N1c1RhYiIsInRhYiIsImdyb3VwSWQiLCJtYXhpbWl6ZWRHcm91cElkIiwibm9kZSIsInBydW5lV29ya2JlbmNoIiwiX3BydW5lIiwicHJ1bmUiLCJfdGFicyQwJGlkIiwiX3RhYnMkIiwiZmlsdGVyIiwibGVuZ3RoIiwia2VlcEVtcHR5Iiwic29tZSIsImdyb3VwcyIsInVuZGVmaW5lZCIsImNvbnRlbnRLZXkiLCJjb250ZW50IiwiX2NvbnRlbnQkZW50aXR5SWQiLCJ1bmxvY2tlZEdyb3VwIiwiX2dyb3VwcyRmaW5kIiwiZ3JvdXAiLCJsb2NrZWQiLCJ1bmxvY2tlZCIsImRpcmVjdGlvbiIsInJhdGlvIiwib3BlblRhYiIsImN1cnJlbnQiLCJuZXdJZCIsInBlcm1hbmVudCIsInNvdXJjZUlkIiwia2VlcCIsIl9zZXNzaW9uJHRhYnMkZmluZCIsIm1hcCIsInRlbXBvcmFyeSIsImV4aXN0aW5nIiwidmFsdWVzIiwiZmluZEluZGV4IiwiaGFzIiwic3BsaWNlIiwicHVzaCIsImFjdGl2YXRlTmVpZ2hib3VyIiwibGVhdmluZyIsInNpYmxpbmdzIiwiaW5kZXgiLCJpbmRleE9mIiwicmVtYWluaW5nIiwiX3JlbWFpbmluZyRNYXRoJG1pbiRpIiwiX3JlbWFpbmluZyRNYXRoJG1pbiIsIk1hdGgiLCJtaW4iLCJjbG9zZVRhYiIsInNlbGVjdGVkSWRzIiwic2VsZWN0ZWQiLCJzZWxlY3RBZGphY2VudFRhYiIsInNwbGl0R3JvdXAiLCJzaWRlIiwiYmVmb3JlIiwibW92ZVRhYiIsImJlZm9yZUlkIiwibmV3R3JvdXBJZCIsImNyeXB0byIsInJhbmRvbVVVSUQiLCJhbG9uZSIsIm90aGVyIiwibGVmdCIsInRhcmdldElkIiwic29ydCIsIk51bWJlciIsInBpbm5lZCIsInZhbHVlc1NjaGVtYSIsInJlY29yZCIsInVua25vd24iLCJzYXZlZFRhYlNjaGVtYSIsImNhdGNoIiwiYm9vbGVhbiIsIm9wdGlvbmFsIiwiaW5uZXJWaWV3Iiwic2F2ZWRMYXlvdXRTY2hlbWEiLCJsYXp5IiwibnVtYmVyIiwidHJhbnNmb3JtIiwibWF4Iiwic2F2ZWRTZXNzaW9uU2NoZW1hIiwiYXJyYXkiLCJyZWZpbmUiLCJpZHMiLCJsYXlvdXRJZHMiLCJTZXQiLCJzaXplIiwiY2xvc2VkVGFicyIsImlubmVyRm9jdXNlZElkIiwid2luZG93U3RhdGUiLCJ3aW5kb3dTdGF0ZVNjaGVtYSIsInJlc3RvcmVUYWJzIiwic2F2ZWQiLCJncm91cElkcyIsInByZXZpZXdHcm91cHMiLCJmbGF0TWFwIiwidmFsdWUiLCJzdWNjZXNzIiwiZGF0YSIsInNhZmVQYXJzZSIsImFkZCIsImluY2x1ZGVzIiwicmVzdG9yZVdvcmtiZW5jaCIsIl9kYXRhJGxheW91dCIsIl9kYXRhJGFjdGl2ZUdyb3VwSWQiLCJzbGljZSJdLCJzb3VyY2VzIjpbIndvcmtiZW5jaFRhYnMudHMiXSwic291cmNlc0NvbnRlbnQiOlsiaW1wb3J0IHsgeiB9IGZyb20gJ3pvZCdcclxuaW1wb3J0IHsgd2luZG93U3RhdGVTY2hlbWEsIHR5cGUgV2luZG93U3RhdGUgfSBmcm9tICcuL3dpbmRvd1N0YXRlLnRzJ1xyXG5cclxuY29uc3QgdGFiQ29udGVudFNjaGVtYSA9IHouZGlzY3JpbWluYXRlZFVuaW9uKCdraW5kJywgW1xyXG4gIHoub2JqZWN0KHsga2luZDogei5saXRlcmFsKCdpbmJveCcpIH0pLFxyXG4gIHoub2JqZWN0KHtcclxuICAgIGtpbmQ6IHouZW51bShbJ2lkZWEnLCAnaWRlYXMnLCAncHJvamVjdCcsICdwcm9qZWN0RWRpdG9yJywgJ3dvcmtJdGVtJywgJ3N1cHBvcnRpbmcnXSksXHJcbiAgICBlbnRpdHlJZDogei5zdHJpbmcoKVxyXG4gIH0pLFxyXG4gIHoub2JqZWN0KHtcclxuICAgIGtpbmQ6IHoubGl0ZXJhbCgnY29udmVyc2F0aW9uJyksXHJcbiAgICBlbnRpdHlJZDogei5zdHJpbmcoKS5udWxsYWJsZSgpLFxyXG4gICAgcHJvamVjdElkOiB6LnN0cmluZygpLm51bGxhYmxlKClcclxuICB9KVxyXG5dKVxyXG5leHBvcnQgdHlwZSBUYWJDb250ZW50ID0gei5pbmZlcjx0eXBlb2YgdGFiQ29udGVudFNjaGVtYT5cclxuXHJcbmV4cG9ydCBpbnRlcmZhY2UgV29ya2JlbmNoVGFiIHtcclxuICBpZDogc3RyaW5nXHJcbiAgZ3JvdXBJZDogc3RyaW5nXHJcbiAgY29udGVudDogVGFiQ29udGVudFxyXG4gIHRlbXBvcmFyeTogYm9vbGVhblxyXG4gIHBpbm5lZD86IGJvb2xlYW5cclxuICBpbm5lclZpZXc/OiB7IGRpcmVjdGlvbjogJ2hvcml6b250YWwnIHwgJ3ZlcnRpY2FsJzsgdmFsdWVzOiBSZWNvcmQ8c3RyaW5nLCB1bmtub3duPiB9XHJcbiAgdmFsdWVzOiBSZWNvcmQ8c3RyaW5nLCB1bmtub3duPlxyXG59XHJcblxyXG5leHBvcnQgaW50ZXJmYWNlIFdvcmtiZW5jaFNlc3Npb24ge1xyXG4gIHRhYnM6IFdvcmtiZW5jaFRhYltdXHJcbiAgbGF5b3V0OiBUYWJMYXlvdXRcclxuICBhY3RpdmVHcm91cElkOiBzdHJpbmdcclxuICBzZWxlY3RlZElkcz86IHN0cmluZ1tdXHJcbiAgY2xvc2VkVGFicz86IFdvcmtiZW5jaFRhYltdXHJcbiAgbWF4aW1pemVkR3JvdXBJZD86IHN0cmluZ1xyXG4gIGlubmVyRm9jdXNlZElkPzogc3RyaW5nXHJcbiAgd2luZG93U3RhdGU/OiBXaW5kb3dTdGF0ZVxyXG59XHJcblxyXG5leHBvcnQgaW50ZXJmYWNlIFdvcmtiZW5jaEdyb3VwIHtcclxuICBraW5kOiAnZ3JvdXAnXHJcbiAgaWQ6IHN0cmluZ1xyXG4gIGFjdGl2ZUlkOiBzdHJpbmcgfCBudWxsXHJcbiAgbG9ja2VkPzogYm9vbGVhblxyXG4gIGtlZXBFbXB0eT86IGJvb2xlYW5cclxufVxyXG5cclxuZXhwb3J0IGludGVyZmFjZSBXb3JrYmVuY2hTcGxpdCB7XHJcbiAga2luZDogJ3NwbGl0J1xyXG4gIGlkOiBzdHJpbmdcclxuICBkaXJlY3Rpb246ICdob3Jpem9udGFsJyB8ICd2ZXJ0aWNhbCdcclxuICByYXRpbzogbnVtYmVyXHJcbiAgZmlyc3Q6IFRhYkxheW91dFxyXG4gIHNlY29uZDogVGFiTGF5b3V0XHJcbn1cclxuXHJcbmV4cG9ydCB0eXBlIFRhYkxheW91dCA9IFdvcmtiZW5jaEdyb3VwIHwgV29ya2JlbmNoU3BsaXRcclxuZXhwb3J0IHR5cGUgU3BsaXRTaWRlID0gJ2xlZnQnIHwgJ3JpZ2h0JyB8ICd0b3AnIHwgJ2JvdHRvbSdcclxuXHJcbmV4cG9ydCBjb25zdCBlbXB0eVdvcmtiZW5jaDogV29ya2JlbmNoU2Vzc2lvbiA9IHtcclxuICB0YWJzOiBbXSxcclxuICBsYXlvdXQ6IHsga2luZDogJ2dyb3VwJywgaWQ6ICdtYWluJywgYWN0aXZlSWQ6IG51bGwgfSxcclxuICBhY3RpdmVHcm91cElkOiAnbWFpbidcclxufVxyXG5cclxuZXhwb3J0IGZ1bmN0aW9uIHdvcmtiZW5jaEdyb3VwcyhsYXlvdXQ6IFRhYkxheW91dCk6IFdvcmtiZW5jaEdyb3VwW10ge1xyXG4gIHJldHVybiBsYXlvdXQua2luZCA9PT0gJ2dyb3VwJ1xyXG4gICAgPyBbbGF5b3V0XVxyXG4gICAgOiBbLi4ud29ya2JlbmNoR3JvdXBzKGxheW91dC5maXJzdCksIC4uLndvcmtiZW5jaEdyb3VwcyhsYXlvdXQuc2Vjb25kKV1cclxufVxyXG5cclxuZXhwb3J0IGZ1bmN0aW9uIGFjdGl2ZVRhYklkKHNlc3Npb246IFdvcmtiZW5jaFNlc3Npb24pOiBzdHJpbmcgfCBudWxsIHtcclxuICByZXR1cm4gKFxyXG4gICAgd29ya2JlbmNoR3JvdXBzKHNlc3Npb24ubGF5b3V0KS5maW5kKCh7IGlkIH0pID0+IGlkID09PSBzZXNzaW9uLmFjdGl2ZUdyb3VwSWQpPy5hY3RpdmVJZCA/PyBudWxsXHJcbiAgKVxyXG59XHJcblxyXG5leHBvcnQgZnVuY3Rpb24gdXBkYXRlTGF5b3V0KFxyXG4gIGxheW91dDogVGFiTGF5b3V0LFxyXG4gIGlkOiBzdHJpbmcsXHJcbiAgdXBkYXRlOiAobm9kZTogVGFiTGF5b3V0KSA9PiBUYWJMYXlvdXRcclxuKTogVGFiTGF5b3V0IHtcclxuICBpZiAobGF5b3V0LmlkID09PSBpZCkgcmV0dXJuIHVwZGF0ZShsYXlvdXQpXHJcbiAgcmV0dXJuIGxheW91dC5raW5kID09PSAnZ3JvdXAnXHJcbiAgICA/IGxheW91dFxyXG4gICAgOiB7XHJcbiAgICAgICAgLi4ubGF5b3V0LFxyXG4gICAgICAgIGZpcnN0OiB1cGRhdGVMYXlvdXQobGF5b3V0LmZpcnN0LCBpZCwgdXBkYXRlKSxcclxuICAgICAgICBzZWNvbmQ6IHVwZGF0ZUxheW91dChsYXlvdXQuc2Vjb25kLCBpZCwgdXBkYXRlKVxyXG4gICAgICB9XHJcbn1cclxuXHJcbmV4cG9ydCBmdW5jdGlvbiBmb2N1c1RhYihzZXNzaW9uOiBXb3JrYmVuY2hTZXNzaW9uLCBpZDogc3RyaW5nKTogV29ya2JlbmNoU2Vzc2lvbiB7XHJcbiAgY29uc3QgdGFiID0gc2Vzc2lvbi50YWJzLmZpbmQoKHRhYikgPT4gdGFiLmlkID09PSBpZClcclxuICBpZiAoIXRhYikgcmV0dXJuIHNlc3Npb25cclxuICByZXR1cm4ge1xyXG4gICAgLi4uc2Vzc2lvbixcclxuICAgIGFjdGl2ZUdyb3VwSWQ6IHRhYi5ncm91cElkLFxyXG4gICAgLi4uKHNlc3Npb24ubWF4aW1pemVkR3JvdXBJZCAmJiBzZXNzaW9uLm1heGltaXplZEdyb3VwSWQgIT09IHRhYi5ncm91cElkXHJcbiAgICAgID8geyBtYXhpbWl6ZWRHcm91cElkOiB0YWIuZ3JvdXBJZCB9XHJcbiAgICAgIDoge30pLFxyXG4gICAgbGF5b3V0OiB1cGRhdGVMYXlvdXQoc2Vzc2lvbi5sYXlvdXQsIHRhYi5ncm91cElkLCAobm9kZSkgPT4gKHsgLi4ubm9kZSwgYWN0aXZlSWQ6IGlkIH0pKVxyXG4gIH1cclxufVxyXG5cclxuZXhwb3J0IGZ1bmN0aW9uIHBydW5lV29ya2JlbmNoKHNlc3Npb246IFdvcmtiZW5jaFNlc3Npb24pOiBXb3JrYmVuY2hTZXNzaW9uIHtcclxuICBjb25zdCBwcnVuZSA9IChub2RlOiBUYWJMYXlvdXQpOiBUYWJMYXlvdXQgfCBudWxsID0+IHtcclxuICAgIGlmIChub2RlLmtpbmQgPT09ICdncm91cCcpIHtcclxuICAgICAgY29uc3QgdGFicyA9IHNlc3Npb24udGFicy5maWx0ZXIoKHsgZ3JvdXBJZCB9KSA9PiBncm91cElkID09PSBub2RlLmlkKVxyXG4gICAgICByZXR1cm4gdGFicy5sZW5ndGggfHwgbm9kZS5rZWVwRW1wdHlcclxuICAgICAgICA/IHtcclxuICAgICAgICAgICAgLi4ubm9kZSxcclxuICAgICAgICAgICAgYWN0aXZlSWQ6IHRhYnMuc29tZSgoeyBpZCB9KSA9PiBpZCA9PT0gbm9kZS5hY3RpdmVJZClcclxuICAgICAgICAgICAgICA/IG5vZGUuYWN0aXZlSWRcclxuICAgICAgICAgICAgICA6ICh0YWJzWzBdPy5pZCA/PyBudWxsKVxyXG4gICAgICAgICAgfVxyXG4gICAgICAgIDogbnVsbFxyXG4gICAgfVxyXG4gICAgY29uc3QgZmlyc3QgPSBwcnVuZShub2RlLmZpcnN0KVxyXG4gICAgY29uc3Qgc2Vjb25kID0gcHJ1bmUobm9kZS5zZWNvbmQpXHJcbiAgICByZXR1cm4gZmlyc3QgJiYgc2Vjb25kID8geyAuLi5ub2RlLCBmaXJzdCwgc2Vjb25kIH0gOiAoZmlyc3QgPz8gc2Vjb25kKVxyXG4gIH1cclxuICBjb25zdCBsYXlvdXQgPSBwcnVuZShzZXNzaW9uLmxheW91dCkgPz8gZW1wdHlXb3JrYmVuY2gubGF5b3V0XHJcbiAgY29uc3QgZ3JvdXBzID0gd29ya2JlbmNoR3JvdXBzKGxheW91dClcclxuICByZXR1cm4ge1xyXG4gICAgLi4uc2Vzc2lvbixcclxuICAgIGxheW91dCxcclxuICAgIC4uLihzZXNzaW9uLm1heGltaXplZEdyb3VwSWQgJiYgIWdyb3Vwcy5zb21lKCh7IGlkIH0pID0+IGlkID09PSBzZXNzaW9uLm1heGltaXplZEdyb3VwSWQpXHJcbiAgICAgID8geyBtYXhpbWl6ZWRHcm91cElkOiB1bmRlZmluZWQgfVxyXG4gICAgICA6IHt9KSxcclxuICAgIGFjdGl2ZUdyb3VwSWQ6IGdyb3Vwcy5zb21lKCh7IGlkIH0pID0+IGlkID09PSBzZXNzaW9uLmFjdGl2ZUdyb3VwSWQpXHJcbiAgICAgID8gc2Vzc2lvbi5hY3RpdmVHcm91cElkXHJcbiAgICAgIDogZ3JvdXBzWzBdLmlkXHJcbiAgfVxyXG59XHJcblxyXG5leHBvcnQgZnVuY3Rpb24gY29udGVudEtleShjb250ZW50OiBUYWJDb250ZW50KTogc3RyaW5nIHtcclxuICByZXR1cm4gY29udGVudC5raW5kID09PSAnaW5ib3gnXHJcbiAgICA/ICdpbmJveCdcclxuICAgIDogY29udGVudC5raW5kID09PSAnY29udmVyc2F0aW9uJ1xyXG4gICAgICA/IGBjb252ZXJzYXRpb246JHtjb250ZW50LmVudGl0eUlkID8/IGBuZXc6JHtjb250ZW50LnByb2plY3RJZH1gfWBcclxuICAgICAgOiBgJHtjb250ZW50LmtpbmR9OiR7Y29udGVudC5lbnRpdHlJZH1gXHJcbn1cclxuXHJcbi8qKiBUaGUgZ3JvdXAgZm9yIGEgbmV3IHRhYiwgd2hpY2ggaXMgc3BsaXQgb2ZmIHdoZW4gZXZlcnkgZ3JvdXAgaXMgbG9ja2VkLiAqL1xyXG5mdW5jdGlvbiB1bmxvY2tlZEdyb3VwKFxyXG4gIHNlc3Npb246IFdvcmtiZW5jaFNlc3Npb24sXHJcbiAgaWQ6IHN0cmluZ1xyXG4pOiB7IGxheW91dDogVGFiTGF5b3V0OyBncm91cElkOiBzdHJpbmcgfSB7XHJcbiAgY29uc3QgeyBsYXlvdXQsIGFjdGl2ZUdyb3VwSWQgfSA9IHNlc3Npb25cclxuICBjb25zdCBncm91cHMgPSB3b3JrYmVuY2hHcm91cHMobGF5b3V0KVxyXG4gIGlmICghZ3JvdXBzLmZpbmQoKGdyb3VwKSA9PiBncm91cC5pZCA9PT0gYWN0aXZlR3JvdXBJZCk/LmxvY2tlZClcclxuICAgIHJldHVybiB7IGxheW91dCwgZ3JvdXBJZDogYWN0aXZlR3JvdXBJZCB9XHJcbiAgY29uc3QgdW5sb2NrZWQgPSBncm91cHMuZmluZCgoZ3JvdXApID0+ICFncm91cC5sb2NrZWQpXHJcbiAgaWYgKHVubG9ja2VkKSByZXR1cm4geyBsYXlvdXQsIGdyb3VwSWQ6IHVubG9ja2VkLmlkIH1cclxuICBjb25zdCBncm91cElkID0gYCR7aWR9LWdyb3VwYFxyXG4gIHJldHVybiB7XHJcbiAgICBncm91cElkLFxyXG4gICAgbGF5b3V0OiB7XHJcbiAgICAgIGtpbmQ6ICdzcGxpdCcsXHJcbiAgICAgIGlkOiBgJHtpZH0tc3BsaXRgLFxyXG4gICAgICBkaXJlY3Rpb246ICdob3Jpem9udGFsJyxcclxuICAgICAgcmF0aW86IDAuNSxcclxuICAgICAgZmlyc3Q6IGxheW91dCxcclxuICAgICAgc2Vjb25kOiB7IGtpbmQ6ICdncm91cCcsIGlkOiBncm91cElkLCBhY3RpdmVJZDogbnVsbCB9XHJcbiAgICB9XHJcbiAgfVxyXG59XHJcblxyXG4vKiogU2hvd3MgY29udGVudCBpbiB0aGUgYWN0aXZlIGdyb3VwLCBpbiBpdHMgb3BlbiB0YWIgb3IgaW4gYSBuZXcgb25lIHdpdGggdGhlIGdpdmVuIGlkLiAqL1xyXG5leHBvcnQgZnVuY3Rpb24gb3BlblRhYihcclxuICBjdXJyZW50OiBXb3JrYmVuY2hTZXNzaW9uLFxyXG4gIGNvbnRlbnQ6IFRhYkNvbnRlbnQsXHJcbiAgbmV3SWQ6IHN0cmluZyxcclxuICB7XHJcbiAgICBwZXJtYW5lbnQgPSBmYWxzZSxcclxuICAgIHNvdXJjZUlkLFxyXG4gICAga2VlcFxyXG4gIH06IHtcclxuICAgIHBlcm1hbmVudD86IGJvb2xlYW5cclxuICAgIC8qKiBUaGUgdGFiIGZyb20gd2hpY2ggdGhlIGNvbnRlbnQgd2FzIG9wZW5lZCwgd2hpY2ggc3RheXMgb3Blbi4gKi9cclxuICAgIHNvdXJjZUlkPzogc3RyaW5nXHJcbiAgICAvKiogVGFicyB0aGF0IHRoZSBjb250ZW50IG11c3Qgbm90IHJlcGxhY2UsIGV2ZW4gaWYgdGhleSBhcmUgcHJldmlld3MuICovXHJcbiAgICBrZWVwPzogUmVhZG9ubHlTZXQ8c3RyaW5nPlxyXG4gIH0gPSB7fVxyXG4pOiBXb3JrYmVuY2hTZXNzaW9uIHtcclxuICBjb25zdCB7IGxheW91dCwgZ3JvdXBJZCB9ID0gdW5sb2NrZWRHcm91cChjdXJyZW50LCBuZXdJZClcclxuICBjb25zdCBzZXNzaW9uID0ge1xyXG4gICAgLi4uY3VycmVudCxcclxuICAgIGxheW91dCxcclxuICAgIHRhYnM6IGN1cnJlbnQudGFicy5tYXAoKHRhYikgPT4gKHRhYi5pZCA9PT0gc291cmNlSWQgPyB7IC4uLnRhYiwgdGVtcG9yYXJ5OiBmYWxzZSB9IDogdGFiKSlcclxuICB9XHJcbiAgY29uc3QgZXhpc3RpbmcgPVxyXG4gICAgc2Vzc2lvbi50YWJzLmZpbmQoXHJcbiAgICAgICh0YWIpID0+IHRhYi5ncm91cElkID09PSBncm91cElkICYmIGNvbnRlbnRLZXkodGFiLmNvbnRlbnQpID09PSBjb250ZW50S2V5KGNvbnRlbnQpXHJcbiAgICApID8/IHNlc3Npb24udGFicy5maW5kKCh0YWIpID0+IGNvbnRlbnRLZXkodGFiLmNvbnRlbnQpID09PSBjb250ZW50S2V5KGNvbnRlbnQpKVxyXG4gIGlmIChleGlzdGluZylcclxuICAgIHJldHVybiBmb2N1c1RhYihcclxuICAgICAge1xyXG4gICAgICAgIC4uLnNlc3Npb24sXHJcbiAgICAgICAgdGFiczogc2Vzc2lvbi50YWJzLm1hcCgodGFiKSA9PlxyXG4gICAgICAgICAgdGFiLmlkID09PSBleGlzdGluZy5pZCAmJiBwZXJtYW5lbnQgPyB7IC4uLnRhYiwgdGVtcG9yYXJ5OiBmYWxzZSB9IDogdGFiXHJcbiAgICAgICAgKVxyXG4gICAgICB9LFxyXG4gICAgICBleGlzdGluZy5pZFxyXG4gICAgKVxyXG4gIGNvbnN0IHRhYjogV29ya2JlbmNoVGFiID0geyBpZDogbmV3SWQsIGdyb3VwSWQsIGNvbnRlbnQsIHRlbXBvcmFyeTogIXBlcm1hbmVudCwgdmFsdWVzOiB7fSB9XHJcbiAgY29uc3QgdGVtcG9yYXJ5ID0gc2Vzc2lvbi50YWJzLmZpbmRJbmRleChcclxuICAgICh0YWIpID0+IHRhYi50ZW1wb3JhcnkgJiYgdGFiLmdyb3VwSWQgPT09IGdyb3VwSWQgJiYgIWtlZXA/Lmhhcyh0YWIuaWQpXHJcbiAgKVxyXG4gIGNvbnN0IHRhYnMgPSBbLi4uc2Vzc2lvbi50YWJzXVxyXG4gIGlmICghcGVybWFuZW50ICYmIHRlbXBvcmFyeSA+PSAwKSB0YWJzLnNwbGljZSh0ZW1wb3JhcnksIDEsIHRhYilcclxuICBlbHNlIHRhYnMucHVzaCh0YWIpXHJcbiAgcmV0dXJuIHBydW5lV29ya2JlbmNoKGZvY3VzVGFiKHsgLi4uc2Vzc2lvbiwgdGFicyB9LCBuZXdJZCkpXHJcbn1cclxuXHJcbi8qKiBUaGUgbGF5b3V0IG9uY2UgYSB0YWIgbGVhdmVzIGl0cyBncm91cCwgd2hlcmUgdGhlIG5leHQgdGFiIGJlY29tZXMgYWN0aXZlIGlmIGl0IHdhcy4gKi9cclxuZnVuY3Rpb24gYWN0aXZhdGVOZWlnaGJvdXIoc2Vzc2lvbjogV29ya2JlbmNoU2Vzc2lvbiwgbGVhdmluZzogV29ya2JlbmNoVGFiKTogVGFiTGF5b3V0IHtcclxuICBjb25zdCBzaWJsaW5ncyA9IHNlc3Npb24udGFicy5maWx0ZXIoKHsgZ3JvdXBJZCB9KSA9PiBncm91cElkID09PSBsZWF2aW5nLmdyb3VwSWQpXHJcbiAgY29uc3QgaW5kZXggPSBzaWJsaW5ncy5pbmRleE9mKGxlYXZpbmcpXHJcbiAgY29uc3QgcmVtYWluaW5nID0gc2libGluZ3MuZmlsdGVyKCh0YWIpID0+IHRhYiAhPT0gbGVhdmluZylcclxuICByZXR1cm4gdXBkYXRlTGF5b3V0KHNlc3Npb24ubGF5b3V0LCBsZWF2aW5nLmdyb3VwSWQsIChub2RlKSA9PlxyXG4gICAgbm9kZS5raW5kID09PSAnZ3JvdXAnICYmIG5vZGUuYWN0aXZlSWQgPT09IGxlYXZpbmcuaWRcclxuICAgICAgPyB7IC4uLm5vZGUsIGFjdGl2ZUlkOiByZW1haW5pbmdbTWF0aC5taW4oaW5kZXgsIHJlbWFpbmluZy5sZW5ndGggLSAxKV0/LmlkID8/IG51bGwgfVxyXG4gICAgICA6IG5vZGVcclxuICApXHJcbn1cclxuXHJcbmV4cG9ydCBmdW5jdGlvbiBjbG9zZVRhYihzZXNzaW9uOiBXb3JrYmVuY2hTZXNzaW9uLCBpZDogc3RyaW5nKTogV29ya2JlbmNoU2Vzc2lvbiB7XHJcbiAgY29uc3QgdGFiID0gc2Vzc2lvbi50YWJzLmZpbmQoKHRhYikgPT4gdGFiLmlkID09PSBpZClcclxuICBpZiAoIXRhYikgcmV0dXJuIHNlc3Npb25cclxuICByZXR1cm4gcHJ1bmVXb3JrYmVuY2goe1xyXG4gICAgLi4uc2Vzc2lvbixcclxuICAgIHRhYnM6IHNlc3Npb24udGFicy5maWx0ZXIoKHRhYikgPT4gdGFiLmlkICE9PSBpZCksXHJcbiAgICAuLi4oc2Vzc2lvbi5zZWxlY3RlZElkc1xyXG4gICAgICA/IHsgc2VsZWN0ZWRJZHM6IHNlc3Npb24uc2VsZWN0ZWRJZHMuZmlsdGVyKChzZWxlY3RlZCkgPT4gc2VsZWN0ZWQgIT09IGlkKSB9XHJcbiAgICAgIDoge30pLFxyXG4gICAgbGF5b3V0OiBhY3RpdmF0ZU5laWdoYm91cihzZXNzaW9uLCB0YWIpXHJcbiAgfSlcclxufVxyXG5cclxuZXhwb3J0IGZ1bmN0aW9uIHNlbGVjdEFkamFjZW50VGFiKHNlc3Npb246IFdvcmtiZW5jaFNlc3Npb24sIGRpcmVjdGlvbjogbnVtYmVyKTogV29ya2JlbmNoU2Vzc2lvbiB7XHJcbiAgY29uc3QgdGFicyA9IHNlc3Npb24udGFicy5maWx0ZXIoKHsgZ3JvdXBJZCB9KSA9PiBncm91cElkID09PSBzZXNzaW9uLmFjdGl2ZUdyb3VwSWQpXHJcbiAgaWYgKCF0YWJzLmxlbmd0aCkgcmV0dXJuIHNlc3Npb25cclxuICBjb25zdCBpbmRleCA9IHRhYnMuZmluZEluZGV4KCh0YWIpID0+IHRhYi5pZCA9PT0gYWN0aXZlVGFiSWQoc2Vzc2lvbikpXHJcbiAgcmV0dXJuIGZvY3VzVGFiKHNlc3Npb24sIHRhYnNbKGluZGV4ICsgZGlyZWN0aW9uICsgdGFicy5sZW5ndGgpICUgdGFicy5sZW5ndGhdLmlkKVxyXG59XHJcblxyXG5leHBvcnQgaW50ZXJmYWNlIFRhYkRlc3RpbmF0aW9uIHtcclxuICBncm91cElkOiBzdHJpbmdcclxuICAvKiogVGhlIHRhYiBiZWZvcmUgd2hpY2ggdGhlIG1vdmVkIG9uZSBpcyBwbGFjZWQsIGluc3RlYWQgb2YgbGFzdC4gKi9cclxuICBiZWZvcmVJZD86IHN0cmluZ1xyXG4gIC8qKiBTcGxpdHMgdGhlIGdyb3VwIGFuZCBtb3ZlcyBpbnRvIHRoZSBuZXcgaGFsZi4gKi9cclxuICBzaWRlPzogU3BsaXRTaWRlXHJcbn1cclxuXHJcbmZ1bmN0aW9uIHNwbGl0R3JvdXAoXHJcbiAgbGF5b3V0OiBUYWJMYXlvdXQsXHJcbiAgZ3JvdXBJZDogc3RyaW5nLFxyXG4gIHNpZGU6IFNwbGl0U2lkZSxcclxuICBncm91cDogV29ya2JlbmNoR3JvdXBcclxuKTogVGFiTGF5b3V0IHtcclxuICBjb25zdCBiZWZvcmUgPSBzaWRlID09PSAnbGVmdCcgfHwgc2lkZSA9PT0gJ3RvcCdcclxuICByZXR1cm4gdXBkYXRlTGF5b3V0KGxheW91dCwgZ3JvdXBJZCwgKG5vZGUpID0+ICh7XHJcbiAgICBraW5kOiAnc3BsaXQnLFxyXG4gICAgaWQ6IGAke2dyb3VwLmlkfS1zcGxpdGAsXHJcbiAgICBkaXJlY3Rpb246IHNpZGUgPT09ICdsZWZ0JyB8fCBzaWRlID09PSAncmlnaHQnID8gJ2hvcml6b250YWwnIDogJ3ZlcnRpY2FsJyxcclxuICAgIHJhdGlvOiAwLjUsXHJcbiAgICBmaXJzdDogYmVmb3JlID8gZ3JvdXAgOiBub2RlLFxyXG4gICAgc2Vjb25kOiBiZWZvcmUgPyBub2RlIDogZ3JvdXBcclxuICB9KSlcclxufVxyXG5cclxuZXhwb3J0IGZ1bmN0aW9uIG1vdmVUYWIoXHJcbiAgc2Vzc2lvbjogV29ya2JlbmNoU2Vzc2lvbixcclxuICBpZDogc3RyaW5nLFxyXG4gIHsgZ3JvdXBJZCwgYmVmb3JlSWQsIHNpZGUgfTogVGFiRGVzdGluYXRpb24sXHJcbiAgbmV3R3JvdXBJZDogc3RyaW5nID0gY3J5cHRvLnJhbmRvbVVVSUQoKVxyXG4pOiBXb3JrYmVuY2hTZXNzaW9uIHtcclxuICBjb25zdCB0YWIgPSBzZXNzaW9uLnRhYnMuZmluZCgodGFiKSA9PiB0YWIuaWQgPT09IGlkKVxyXG4gIGlmICghdGFiIHx8ICF3b3JrYmVuY2hHcm91cHMoc2Vzc2lvbi5sYXlvdXQpLnNvbWUoKHsgaWQgfSkgPT4gaWQgPT09IGdyb3VwSWQpIHx8IGJlZm9yZUlkID09PSBpZClcclxuICAgIHJldHVybiBzZXNzaW9uXHJcbiAgY29uc3QgYWxvbmUgPSBzZXNzaW9uLnRhYnMuZmlsdGVyKChvdGhlcikgPT4gb3RoZXIuZ3JvdXBJZCA9PT0gdGFiLmdyb3VwSWQpLmxlbmd0aCA9PT0gMVxyXG4gIGlmIChzaWRlICYmIHRhYi5ncm91cElkID09PSBncm91cElkICYmIGFsb25lKSByZXR1cm4gc2Vzc2lvblxyXG4gIGNvbnN0IGxlZnQgPSBhY3RpdmF0ZU5laWdoYm91cihzZXNzaW9uLCB0YWIpXHJcbiAgY29uc3QgbGF5b3V0ID0gc2lkZVxyXG4gICAgPyBzcGxpdEdyb3VwKGxlZnQsIGdyb3VwSWQsIHNpZGUsIHsga2luZDogJ2dyb3VwJywgaWQ6IG5ld0dyb3VwSWQsIGFjdGl2ZUlkOiBpZCB9KVxyXG4gICAgOiBsZWZ0XHJcbiAgY29uc3QgdGFyZ2V0SWQgPSBzaWRlID8gbmV3R3JvdXBJZCA6IGdyb3VwSWRcclxuICBjb25zdCB0YWJzID0gc2Vzc2lvbi50YWJzLmZpbHRlcigob3RoZXIpID0+IG90aGVyICE9PSB0YWIpXHJcbiAgY29uc3QgaW5kZXggPSBiZWZvcmVJZFxyXG4gICAgPyB0YWJzLmZpbmRJbmRleCgob3RoZXIpID0+IG90aGVyLmlkID09PSBiZWZvcmVJZCAmJiBvdGhlci5ncm91cElkID09PSB0YXJnZXRJZClcclxuICAgIDogLTFcclxuICB0YWJzLnNwbGljZShpbmRleCA8IDAgPyB0YWJzLmxlbmd0aCA6IGluZGV4LCAwLCB7IC4uLnRhYiwgZ3JvdXBJZDogdGFyZ2V0SWQsIHRlbXBvcmFyeTogZmFsc2UgfSlcclxuICB0YWJzLnNvcnQoKGZpcnN0LCBzZWNvbmQpID0+IE51bWJlcighIXNlY29uZC5waW5uZWQpIC0gTnVtYmVyKCEhZmlyc3QucGlubmVkKSlcclxuICByZXR1cm4gcHJ1bmVXb3JrYmVuY2goZm9jdXNUYWIoeyAuLi5zZXNzaW9uLCB0YWJzLCBsYXlvdXQgfSwgaWQpKVxyXG59XHJcblxyXG5jb25zdCB2YWx1ZXNTY2hlbWEgPSB6LnJlY29yZCh6LnN0cmluZygpLCB6LnVua25vd24oKSlcclxuY29uc3Qgc2F2ZWRUYWJTY2hlbWEgPSB6Lm9iamVjdCh7XHJcbiAgaWQ6IHouc3RyaW5nKCksXHJcbiAgZ3JvdXBJZDogei5zdHJpbmcoKS5jYXRjaCgnJyksXHJcbiAgY29udGVudDogdGFiQ29udGVudFNjaGVtYSxcclxuICB0ZW1wb3Jhcnk6IHouYm9vbGVhbigpLmNhdGNoKGZhbHNlKSxcclxuICBwaW5uZWQ6IHoubGl0ZXJhbCh0cnVlKS5vcHRpb25hbCgpLmNhdGNoKHVuZGVmaW5lZCksXHJcbiAgaW5uZXJWaWV3OiB6XHJcbiAgICAub2JqZWN0KHsgZGlyZWN0aW9uOiB6LmVudW0oWydob3Jpem9udGFsJywgJ3ZlcnRpY2FsJ10pLCB2YWx1ZXM6IHZhbHVlc1NjaGVtYSB9KVxyXG4gICAgLm9wdGlvbmFsKClcclxuICAgIC5jYXRjaCh1bmRlZmluZWQpLFxyXG4gIHZhbHVlczogdmFsdWVzU2NoZW1hLmNhdGNoKHt9KVxyXG59KVxyXG5jb25zdCBzYXZlZExheW91dFNjaGVtYTogei5ab2RUeXBlPFRhYkxheW91dD4gPSB6LmxhenkoKCkgPT5cclxuICB6LmRpc2NyaW1pbmF0ZWRVbmlvbigna2luZCcsIFtcclxuICAgIHoub2JqZWN0KHtcclxuICAgICAga2luZDogei5saXRlcmFsKCdncm91cCcpLFxyXG4gICAgICBpZDogei5zdHJpbmcoKSxcclxuICAgICAgYWN0aXZlSWQ6IHouc3RyaW5nKCkubnVsbGFibGUoKS5jYXRjaChudWxsKSxcclxuICAgICAgbG9ja2VkOiB6LmJvb2xlYW4oKS5vcHRpb25hbCgpLFxyXG4gICAgICBrZWVwRW1wdHk6IHouYm9vbGVhbigpLm9wdGlvbmFsKClcclxuICAgIH0pLFxyXG4gICAgei5vYmplY3Qoe1xyXG4gICAgICBraW5kOiB6LmxpdGVyYWwoJ3NwbGl0JyksXHJcbiAgICAgIGlkOiB6LnN0cmluZygpLFxyXG4gICAgICBkaXJlY3Rpb246IHouZW51bShbJ2hvcml6b250YWwnLCAndmVydGljYWwnXSksXHJcbiAgICAgIHJhdGlvOiB6XHJcbiAgICAgICAgLm51bWJlcigpXHJcbiAgICAgICAgLmNhdGNoKDAuNSlcclxuICAgICAgICAudHJhbnNmb3JtKChyYXRpbykgPT4gTWF0aC5tYXgoMC4xLCBNYXRoLm1pbigwLjksIHJhdGlvKSkpLFxyXG4gICAgICBmaXJzdDogc2F2ZWRMYXlvdXRTY2hlbWEsXHJcbiAgICAgIHNlY29uZDogc2F2ZWRMYXlvdXRTY2hlbWFcclxuICAgIH0pXHJcbiAgXSlcclxuKVxyXG5jb25zdCBzYXZlZFNlc3Npb25TY2hlbWEgPSB6Lm9iamVjdCh7XHJcbiAgdGFiczogei5hcnJheSh6LnVua25vd24oKSksXHJcbiAgbGF5b3V0OiBzYXZlZExheW91dFNjaGVtYVxyXG4gICAgLnJlZmluZSgobGF5b3V0KSA9PiB7XHJcbiAgICAgIGNvbnN0IGlkcyA9IGxheW91dElkcyhsYXlvdXQpXHJcbiAgICAgIHJldHVybiBuZXcgU2V0KGlkcykuc2l6ZSA9PT0gaWRzLmxlbmd0aFxyXG4gICAgfSlcclxuICAgIC5udWxsYWJsZSgpXHJcbiAgICAuY2F0Y2gobnVsbCksXHJcbiAgYWN0aXZlR3JvdXBJZDogei5zdHJpbmcoKS5vcHRpb25hbCgpLmNhdGNoKHVuZGVmaW5lZCksXHJcbiAgY2xvc2VkVGFiczogei5hcnJheSh6LnVua25vd24oKSkub3B0aW9uYWwoKS5jYXRjaCh1bmRlZmluZWQpLFxyXG4gIG1heGltaXplZEdyb3VwSWQ6IHouc3RyaW5nKCkub3B0aW9uYWwoKS5jYXRjaCh1bmRlZmluZWQpLFxyXG4gIGlubmVyRm9jdXNlZElkOiB6LnN0cmluZygpLm9wdGlvbmFsKCkuY2F0Y2godW5kZWZpbmVkKSxcclxuICB3aW5kb3dTdGF0ZTogd2luZG93U3RhdGVTY2hlbWEub3B0aW9uYWwoKS5jYXRjaCh1bmRlZmluZWQpXHJcbn0pXHJcblxyXG5mdW5jdGlvbiBsYXlvdXRJZHMobGF5b3V0OiBUYWJMYXlvdXQpOiBzdHJpbmdbXSB7XHJcbiAgcmV0dXJuIGxheW91dC5raW5kID09PSAnZ3JvdXAnXHJcbiAgICA/IFtsYXlvdXQuaWRdXHJcbiAgICA6IFtsYXlvdXQuaWQsIC4uLmxheW91dElkcyhsYXlvdXQuZmlyc3QpLCAuLi5sYXlvdXRJZHMobGF5b3V0LnNlY29uZCldXHJcbn1cclxuXHJcbi8qKiBLZWVwcyBlYWNoIHZhbGlkIHRhYiBvbmNlLCBpbiBhIGtub3duIGdyb3VwLCB3aXRoIGF0IG1vc3Qgb25lIHByZXZpZXcgcGVyIGdyb3VwLiAqL1xyXG5mdW5jdGlvbiByZXN0b3JlVGFicyhzYXZlZDogdW5rbm93bltdLCBsYXlvdXQ6IFRhYkxheW91dCk6IFdvcmtiZW5jaFRhYltdIHtcclxuICBjb25zdCBncm91cElkcyA9IHdvcmtiZW5jaEdyb3VwcyhsYXlvdXQpLm1hcCgoeyBpZCB9KSA9PiBpZClcclxuICBjb25zdCBpZHMgPSBuZXcgU2V0PHN0cmluZz4oKVxyXG4gIGNvbnN0IHByZXZpZXdHcm91cHMgPSBuZXcgU2V0PHN0cmluZz4oKVxyXG4gIHJldHVybiBzYXZlZC5mbGF0TWFwKCh2YWx1ZSkgPT4ge1xyXG4gICAgY29uc3QgeyBzdWNjZXNzLCBkYXRhIH0gPSBzYXZlZFRhYlNjaGVtYS5zYWZlUGFyc2UodmFsdWUpXHJcbiAgICBpZiAoIXN1Y2Nlc3MgfHwgaWRzLmhhcyhkYXRhLmlkKSkgcmV0dXJuIFtdXHJcbiAgICBpZHMuYWRkKGRhdGEuaWQpXHJcbiAgICBjb25zdCBncm91cElkID0gZ3JvdXBJZHMuaW5jbHVkZXMoZGF0YS5ncm91cElkKSA/IGRhdGEuZ3JvdXBJZCA6IGdyb3VwSWRzWzBdXHJcbiAgICBjb25zdCB0ZW1wb3JhcnkgPSBkYXRhLnRlbXBvcmFyeSAmJiAhZGF0YS5waW5uZWQgJiYgIXByZXZpZXdHcm91cHMuaGFzKGdyb3VwSWQpXHJcbiAgICBpZiAodGVtcG9yYXJ5KSBwcmV2aWV3R3JvdXBzLmFkZChncm91cElkKVxyXG4gICAgcmV0dXJuIFt7IC4uLmRhdGEsIGdyb3VwSWQsIHRlbXBvcmFyeSB9XVxyXG4gIH0pXHJcbn1cclxuXHJcbi8qKiBSZWJ1aWxkcyBhIHNhdmVkIHNlc3Npb24sIGRyb3BwaW5nIG9ubHkgdGhlIHBhcnRzIHRoYXQgYXJlIGRhbWFnZWQuICovXHJcbmV4cG9ydCBmdW5jdGlvbiByZXN0b3JlV29ya2JlbmNoKHZhbHVlOiB1bmtub3duKTogV29ya2JlbmNoU2Vzc2lvbiB7XHJcbiAgY29uc3QgeyBzdWNjZXNzLCBkYXRhIH0gPSBzYXZlZFNlc3Npb25TY2hlbWEuc2FmZVBhcnNlKHZhbHVlKVxyXG4gIGlmICghc3VjY2VzcykgcmV0dXJuIGVtcHR5V29ya2JlbmNoXHJcbiAgY29uc3QgbGF5b3V0ID0gZGF0YS5sYXlvdXQgPz8gZW1wdHlXb3JrYmVuY2gubGF5b3V0XHJcbiAgY29uc3QgZ3JvdXBzID0gd29ya2JlbmNoR3JvdXBzKGxheW91dClcclxuICBjb25zdCB0YWJzID0gcmVzdG9yZVRhYnMoZGF0YS50YWJzLCBsYXlvdXQpXHJcbiAgbGV0IHNlc3Npb24gPSBwcnVuZVdvcmtiZW5jaCh7XHJcbiAgICB0YWJzLFxyXG4gICAgbGF5b3V0LFxyXG4gICAgYWN0aXZlR3JvdXBJZDogZGF0YS5hY3RpdmVHcm91cElkID8/IGdyb3Vwc1swXS5pZFxyXG4gIH0pXHJcbiAgaWYgKCFkYXRhLmxheW91dCAmJiB0YWJzLmxlbmd0aCkgc2Vzc2lvbiA9IGZvY3VzVGFiKHNlc3Npb24sIHRhYnNbMF0uaWQpXHJcbiAgaWYgKGRhdGEuY2xvc2VkVGFicylcclxuICAgIHNlc3Npb24uY2xvc2VkVGFicyA9IHJlc3RvcmVUYWJzKGRhdGEuY2xvc2VkVGFicy5zbGljZSgtMjApLCBlbXB0eVdvcmtiZW5jaC5sYXlvdXQpXHJcbiAgaWYgKGdyb3Vwcy5zb21lKCh7IGlkIH0pID0+IGlkID09PSBkYXRhLm1heGltaXplZEdyb3VwSWQpKVxyXG4gICAgc2Vzc2lvbi5tYXhpbWl6ZWRHcm91cElkID0gZGF0YS5tYXhpbWl6ZWRHcm91cElkXHJcbiAgaWYgKHRhYnMuc29tZSgoeyBpZCwgaW5uZXJWaWV3IH0pID0+IGlubmVyVmlldyAmJiBpZCA9PT0gZGF0YS5pbm5lckZvY3VzZWRJZCkpXHJcbiAgICBzZXNzaW9uLmlubmVyRm9jdXNlZElkID0gZGF0YS5pbm5lckZvY3VzZWRJZFxyXG4gIGlmIChkYXRhLndpbmRvd1N0YXRlKSBzZXNzaW9uLndpbmRvd1N0YXRlID0gZGF0YS53aW5kb3dTdGF0ZVxyXG4gIHJldHVybiBzZXNzaW9uXHJcbn1cclxuIl0sIm1hcHBpbmdzIjoiOzs7Ozs7Ozs7Ozs7Ozs7OztBQUFBLElBQUFBLElBQUEsR0FBQUMsT0FBQTtBQUNBLElBQUFDLFlBQUEsR0FBQUQsT0FBQTtBQUVBLE1BQU1FLGdCQUFnQixHQUFHQyxNQUFDLENBQUNDLGtCQUFrQixDQUFDLE1BQU0sRUFBRSxDQUNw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