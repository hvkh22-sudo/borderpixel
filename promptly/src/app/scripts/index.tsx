import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { decorative } from '../../components/a11y';
import { Button } from '../../components/Button';
import { DelayedLoading } from '../../components/DelayedLoading';
import { EmptyState } from '../../components/EmptyState';
import { folderChoiceActions, FolderChips, type LibraryFilter } from '../../components/FolderChips';
import { IconButton } from '../../components/IconButton';
import { keyboardAvoidBehavior } from '../../components/keyboardBehavior';
import { LoadError } from '../../components/LoadError';
import { NameForm } from '../../components/NameForm';
import { notify } from '../../components/notify';
import { Segmented } from '../../components/Segmented';
import { Sheet, SheetActions } from '../../components/Sheet';
import { Text } from '../../components/Text';
import { estimateSpeakingSeconds } from '../../features/voice-follow/text';
import { useSession } from '../../state/session';
import { useFocusData } from '../../hooks/useAsyncData';
import { useSingleFlight } from '../../hooks/useSingleFlight';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useKeyboardHeight } from '../../hooks/useKeyboardHeight';
import { formatDate, formatDuration, t } from '../../localization/i18n';
import { bidiIsolate } from '../../localization/layoutDirection';
import { track } from '../../services/analytics';
import { getRepositories } from '../../services/db';
import { logDiagnostic } from '../../services/diagnosticsLog';
import { announce } from '../../hooks/useAnnounce';
import { useDurationWpm } from '../../state/speakingRate';
import { FolderNameTakenError, type FolderWithCount, type Script, type ScriptSort } from '../../storage/repositories';
import { useTheme } from '../../theme/ThemeProvider';
import { MAX_FONT_SCALE, radius, readable, spacing } from '../../theme/tokens';
import { useReadableGutter } from '../../theme/useReadableGutter';

type SheetState =
  | { kind: 'script'; script: Script }
  | { kind: 'move'; script: Script }
  | { kind: 'newFolder'; moveScript?: Script }
  | { kind: 'folder'; folder: FolderWithCount }
  | { kind: 'rename'; folder: FolderWithCount };

function sheetTitle(sheet: SheetState | null): string | undefined {
  if (!sheet) return undefined;
  if (sheet.kind === 'script') return sheet.script.title;
  if (sheet.kind === 'move') return t('folders.moveTitle', { title: bidiIsolate(sheet.script.title) });
  if (sheet.kind === 'newFolder') return t('folders.newFolder');
  if (sheet.kind === 'folder') return sheet.folder.name;
  return t('folders.renameTitle');
}

type Colors = ReturnType<typeof useTheme>['colors'];

interface ScriptRowProps {
  item: Script;
  folderLabel: string | undefined;
  paceWpm: number;
  colors: Colors;
  onOpen: (s: Script) => void;
  onActions: (s: Script) => void;
  onA11yAction: (s: Script, action: string) => void;
}

/** Memoized: typing in search or opening a sheet does not re-render (or re-tokenize) every row. */
const ScriptRow = memo(function ScriptRow({ item, folderLabel, paceWpm, colors, onOpen, onActions, onA11yAction }: ScriptRowProps) {
  // Reads the whole body the first time it is seen (later mounts hit speakingStatsFor's cache).
  const seconds = useMemo(() => estimateSpeakingSeconds(item.body, paceWpm), [item.body, paceWpm]);
  const label = [item.title, item.favorite ? t('a11y.favorited') : null, `~${formatDuration(seconds)}`, formatDate(item.updatedAt), folderLabel]
    .filter(Boolean)
    .join(', ');
  return (
    <Pressable
      testID="library-script-item"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={t('a11y.openScriptHint')}
      accessibilityActions={[
        { name: 'favorite', label: item.favorite ? t('library.unfavorite') : t('library.favorite') },
        { name: 'move', label: t('library.moveToFolder') },
        { name: 'duplicate', label: t('common.duplicate') },
        { name: 'delete', label: t('common.delete') },
        { name: 'longpress', label: t('library.moreActions') },
      ]}
      onAccessibilityAction={(e) => onA11yAction(item, e.nativeEvent.actionName)}
      onPress={() => onOpen(item)}
      onLongPress={() => onActions(item)}
      style={({ pressed }) => [styles.item, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.85 : 1 }]}
    >
      <View style={styles.flex}>
        <View style={styles.titleRow}>
          {item.favorite ? <Ionicons {...decorative} name="star" size={14} color={colors.warning} /> : null}
          <Text variant="headline" numberOfLines={1} style={styles.flex}>
            {item.title}
          </Text>
        </View>
        <Text muted numberOfLines={2}>
          {item.body || ' '}
        </Text>
        <Text variant="caption" muted numberOfLines={1}>
          ~{formatDuration(seconds)} · {formatDate(item.updatedAt)}
          {folderLabel ? ` · ${folderLabel}` : ''}
        </Text>
      </View>
      <IconButton testID="library-script-more" icon="ellipsis-horizontal" label={t('library.moreActions')} onPress={() => onActions(item)} />
    </Pressable>
  );
});

const NO_FOLDERS: FolderWithCount[] = [];
/** Room below the last result for the Undo snackbar. */
const LIST_BOTTOM_ROOM = 120;

export default function Library() {
  const { colors } = useTheme();
  const gutter = useReadableGutter();
  const [query, setQuery] = useState('');
  // A double tap on + must not create two Untitled scripts, nor open a screen twice.
  const once = useSingleFlight();
  // SQLite is queried once typing pauses (200 ms), not on every keystroke;
  // clearing the field applies at once.
  const debouncedQuery = useDebouncedValue(query, 200);
  const searchQuery = query === '' ? '' : debouncedQuery;
  const [filter, setFilter] = useState<LibraryFilter>({ kind: 'all' });
  const [sort, setSort] = useState<ScriptSort>('updated');
  const [undoId, setUndoId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const paceWpm = useDurationWpm();
  const insets = useSafeAreaInsets();
  // The keyboard covers the list's bottom wherever the window is not resized for it (iOS and
  // edge-to-edge Android 11+, see keyboardAvoidBehavior); on Android 10 and below the OS shrinks the window.
  const keyboardHeight = useKeyboardHeight();
  const keyboardCover = keyboardAvoidBehavior() === 'padding' ? keyboardHeight : 0;
  // iOS reports the keyboard's full height, which already covers the home indicator. Android's
  // ReactRootView reports ime.bottom - systemBars.bottom, so the navigation bar comes on top of it.
  const listBottom =
    LIST_BOTTOM_ROOM +
    (Platform.OS === 'android' && keyboardCover > 0 ? keyboardCover + insets.bottom : Math.max(insets.bottom, keyboardCover));

  // B100: reloads when the editor's write or discard on leaving lands after this screen's focus load.
  const scriptsVersion = useSession((s) => s.scriptsVersion);
  const { data, error: loadError, reload } = useFocusData(async () => {
    try {
      const repos = await getRepositories();
      const folders = await repos.folders.listWithCounts();
      // A folder removed meanwhile falls back to All instead of an empty list.
      const folderId = filter.kind === 'folder' && folders.some((f) => f.id === filter.id) ? filter.id : undefined;
      const scripts = await repos.scripts.list({ query: searchQuery, favoritesOnly: filter.kind === 'favorites', sort, folderId });
      return { folders, scripts, folderId };
    } catch (e) {
      logDiagnostic('storage', 'library_load_failed', e);
      throw e;
    }
  }, [searchQuery, filter, sort, scriptsVersion]);
  // A failed read says so: the last list may belong to another search or filter, and an empty
  // one would look like lost scripts.
  const failed = !!loadError;
  const scripts = data?.scripts;
  const folders = data?.folders ?? NO_FOLDERS;
  const folderName = useMemo(() => new Map(folders.map((f) => [f.id, f.name])), [folders]);
  const activeFilter: LibraryFilter = filter.kind === 'folder' && data && !data.folderId ? { kind: 'all' } : filter;

  /** Runs a folder or script action. A storage failure is said and logged, never an unhandled rejection. */
  const act = async (fn: (r: Awaited<ReturnType<typeof getRepositories>>) => Promise<unknown>) => {
    setSheet(null);
    try {
      await fn(await getRepositories());
    } catch (e) {
      // The name form already refuses taken names; this covers a folder list that changed meanwhile.
      if (e instanceof FolderNameTakenError) notify(t('folders.nameTaken'));
      else {
        logDiagnostic('storage', 'library_action_failed', e);
        notify(t('errors.generic'));
      }
    }
    // Reloaded either way, so the list shows what storage really holds.
    reload();
  };

  const createFolder = (name: string, moveScript?: Script) =>
    act(async (r) => {
      const f = await r.folders.create(name);
      if (moveScript) await r.scripts.moveToFolder(moveScript.id, f.id);
      else setFilter({ kind: 'folder', id: f.id });
    });

  const confirmDeleteFolder = (f: FolderWithCount) => {
    setSheet(null);
    Alert.alert(t('folders.delete'), t('folders.deleteConfirm', { name: bidiIsolate(f.name) }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: () =>
          act(async (r) => {
            await r.folders.remove(f.id);
            if (filter.kind === 'folder' && filter.id === f.id) setFilter({ kind: 'all' });
          }),
      },
    ]);
  };

  // One editor per tap. `once` keeps its identity (useCallback in the hook), so the memoized rows
  // receive a stable onOpen.
  const openScript = useMemo(() => once((s: Script) => router.push(`/scripts/${s.id}`), 'open_script'), [once]);
  const showActions = useCallback((s: Script) => setSheet({ kind: 'script', script: s }), []);
  const closeSheet = () => setSheet(null);
  const toggleFavorite = (s: Script) => act((r) => r.scripts.update(s.id, { favorite: !s.favorite }));
  const deleteScript = (s: Script) =>
    act(async (r) => {
      await r.scripts.remove(s.id);
      setUndoId(s.id);
      // Said on every delete: a second one while Undo still shows keeps the same text, which a
      // change-only announcement would skip. The custom 'delete' action has no other feedback.
      announce(t('library.deleted'));
    });
  // The copy lands in the list without moving focus or scrolling to it, so a screen reader is told.
  // No live region shows this confirmation, so TalkBack needs the announcement too.
  const duplicateScript = (s: Script) =>
    act(async (r) => {
      if (await r.scripts.duplicate(s.id, t('common.copySuffix'))) announce(t('library.duplicated'), 'all');
    });

  /** One screen-reader element per row; the row menu is also offered as custom actions. */
  const onRowAction = (s: Script, action: string) => {
    if (action === 'favorite') void toggleFavorite(s);
    else if (action === 'move') setSheet({ kind: 'move', script: s });
    else if (action === 'duplicate') void duplicateScript(s);
    else if (action === 'delete') void deleteScript(s);
    else showActions(s);
  };
  // Stable identity for memoized rows; always calls the latest handler.
  const rowActionRef = useRef(onRowAction);
  useEffect(() => {
    rowActionRef.current = onRowAction;
  });
  const handleRowAction = useCallback((sc: Script, action: string) => rowActionRef.current(sc, action), []);

  const renderSheet = () => {
    if (!sheet) return null;
    if (sheet.kind === 'script') {
      const s = sheet.script;
      return (
        <SheetActions
          onCancel={closeSheet}
          actions={[
            {
              testID: 'script-action-favorite',
              label: s.favorite ? t('library.unfavorite') : t('library.favorite'),
              icon: s.favorite ? 'star' : 'star-outline',
              onPress: () => toggleFavorite(s),
            },
            { testID: 'script-action-move', label: t('library.moveToFolder'), icon: 'folder-open-outline', onPress: () => setSheet({ kind: 'move', script: s }) },
            { testID: 'script-action-duplicate', label: t('common.duplicate'), icon: 'copy-outline', onPress: () => duplicateScript(s) },
            {
              testID: 'script-action-delete',
              label: t('common.delete'),
              icon: 'trash-outline',
              destructive: true,
              onPress: () => deleteScript(s),
            },
          ]}
        />
      );
    }
    if (sheet.kind === 'move') {
      const s = sheet.script;
      return (
        <SheetActions
          onCancel={closeSheet}
          actions={folderChoiceActions(
            folders,
            s.folderId,
            (id) => act((r) => r.scripts.moveToFolder(s.id, id)),
            () => setSheet({ kind: 'newFolder', moveScript: s }),
          )}
        />
      );
    }
    if (sheet.kind === 'newFolder') {
      const moveScript = sheet.moveScript;
      return (
        <NameForm
          placeholder={t('folders.namePlaceholder')}
          submitLabel={t('folders.create')}
          cancelLabel={t('common.cancel')}
          onCancel={closeSheet}
          onSubmit={(name) => void createFolder(name, moveScript)}
          takenNames={folders.map((x) => x.name)}
          takenMessage={t('folders.nameTaken')}
        />
      );
    }
    const f = sheet.folder;
    if (sheet.kind === 'folder') {
      return (
        <SheetActions
          onCancel={closeSheet}
          actions={[
            { testID: 'folder-action-rename', label: t('common.rename'), icon: 'pencil-outline', onPress: () => setSheet({ kind: 'rename', folder: f }) },
            { testID: 'folder-action-delete', label: t('folders.delete'), icon: 'trash-outline', destructive: true, onPress: () => confirmDeleteFolder(f) },
          ]}
        />
      );
    }
    return (
      <NameForm
        initial={f.name}
        placeholder={t('folders.namePlaceholder')}
        submitLabel={t('common.save')}
        cancelLabel={t('common.cancel')}
        onCancel={closeSheet}
        onSubmit={(name) => void act((r) => r.folders.rename(f.id, name))}
        takenNames={folders.filter((x) => x.id !== f.id).map((x) => x.name)}
        takenMessage={t('folders.nameTaken')}
      />
    );
  };

  const showFolderLabel = activeFilter.kind !== 'folder';
  const renderItem = useCallback(
    ({ item }: { item: Script }) => (
      <ScriptRow
        item={item}
        folderLabel={showFolderLabel && item.folderId ? folderName.get(item.folderId) : undefined}
        paceWpm={paceWpm}
        colors={colors}
        onOpen={openScript}
        onActions={showActions}
        onA11yAction={handleRowAction}
      />
    ),
    [showFolderLabel, folderName, paceWpm, colors, openScript, showActions, handleRowAction],
  );

  const empty = searchQuery ? (
    <EmptyState icon="search-outline" title={t('library.emptySearch', { q: bidiIsolate(searchQuery) })} />
  ) : activeFilter.kind === 'favorites' ? (
    <EmptyState icon="star-outline" title={t('library.emptyFavorites')} body={t('library.emptyFavoritesHint')} />
  ) : activeFilter.kind === 'folder' ? (
    <EmptyState icon="folder-open-outline" title={t('folders.emptyTitle')} body={t('folders.emptyBody')} />
  ) : (
    <EmptyState
      icon="document-text-outline"
      title={t('library.empty')}
      body={t('library.emptyBody')}
      action={<Button testID="library-empty-new" label={t('library.newScript')} icon="add" onPress={once(() => router.push('/create'), 'open_create')} />}
    />
  );

  return (
    <View style={[styles.flex, { backgroundColor: colors.background }]}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <IconButton
              testID="library-new-script"
              icon="add"
              label={t('library.newScript')}
              onPress={once(async () => {
                // A new script starts in the folder being viewed, and starred in Favorites, so it stays
                // in the view it was made in.
                const folderId = activeFilter.kind === 'folder' ? activeFilter.id : null;
                const favorite = activeFilter.kind === 'favorites';
                const s = await (await getRepositories()).scripts.create({ title: t('common.untitled'), body: '', folderId, favorite });
                // The editor still discards it if left untouched (B100): this star is not the user's own.
                if (favorite) useSession.getState().markStarredAtCreation(s.id);
                track({ name: 'script_created', source: 'library' });
                // The first-run step completes when the editor saves text (an untouched one is discarded).
                router.push(`/scripts/${s.id}`);
              }, 'create_script')}
            />
          ),
        }}
      />
      <View style={styles.controls}>
        <View style={[styles.search, { backgroundColor: colors.surface, borderColor: colors.inputBorder }]}>
          <Ionicons {...decorative} name="search" size={18} color={colors.textMuted} />
          <TextInput
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            testID="library-search"
            value={query}
            onChangeText={setQuery}
            placeholder={t('library.search')}
            placeholderTextColor={colors.textMuted}
            style={[styles.searchInput, { color: colors.text }]}
            accessibilityLabel={t('library.search')}
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
          {/* iOS draws its own clear button (clearButtonMode); Android has none. */}
          {Platform.OS === 'android' && query !== '' ? (
            <IconButton testID="library-search-clear" icon="close-circle" label={t('library.clearSearch')} onPress={() => setQuery('')} />
          ) : null}
        </View>
      </View>
      <FolderChips
        folders={folders}
        value={activeFilter}
        onChange={setFilter}
        onNewFolder={() => setSheet({ kind: 'newFolder' })}
        onManageFolder={(f) => setSheet({ kind: 'folder', folder: f })}
      />
      <View style={styles.controls}>
        <Segmented
          accessibilityLabel={t('a11y.sortBy')}
          value={sort}
          onChange={setSort}
          options={[
            { value: 'updated', label: t('library.sortUpdated'), testID: 'library-sort-updated' },
            { value: 'recent', label: t('library.sortRecent'), testID: 'library-sort-recent' },
            { value: 'title', label: t('library.sortTitle'), testID: 'library-sort-title' },
          ]}
        />
      </View>
      <FlatList
        testID="library-list"
        data={failed ? [] : (scripts ?? [])}
        keyExtractor={(s) => s.id}
        contentContainerStyle={[styles.list, { paddingHorizontal: spacing.lg + gutter, paddingBottom: listBottom }]}
        // With the search field focused, the first tap on a result or its "..." acts instead of only
        // closing the keyboard; scrolling the results closes it.
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListEmptyComponent={failed ? <LoadError testID="library-load-retry" onRetry={reload} /> : scripts ? empty : <DelayedLoading />}
        renderItem={renderItem}
      />
      {undoId ? (
        // Keyed by the deleted script so TalkBack's live region re-reads the same text after a second delete.
        <View
          key={undoId}
          testID="library-undo-snackbar"
          style={[styles.snackbar, { bottom: spacing.xxl + insets.bottom, backgroundColor: colors.surfaceRaised, borderColor: colors.border }]}
          accessibilityLiveRegion="polite"
        >
          <Text variant="callout" style={styles.flex}>
            {t('library.deleted')}
          </Text>
          <Button
            testID="library-undo"
            label={t('common.undo')}
            variant="ghost"
            onPress={() =>
              act(async (r) => {
                await r.scripts.restore(undoId);
                setUndoId(null);
                // The snackbar (and its Android live region) unmounts under the user's focus, so
                // both platforms are told. Skipped when the restore throws.
                announce(t('library.restored'), 'all');
              })
            }
          />
          <IconButton testID="library-undo-dismiss" icon="close" label={t('common.close')} onPress={() => setUndoId(null)} />
        </View>
      ) : null}
      <Sheet visible={!!sheet} onClose={closeSheet} title={sheetTitle(sheet)}>
        {renderSheet()}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  controls: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.md },
  search: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radius.pill, paddingHorizontal: spacing.lg, borderWidth: 1, minHeight: 48 },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: spacing.sm },
  list: { gap: spacing.md },
  item: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  snackbar: { position: 'absolute', left: spacing.lg, right: spacing.lg, flexDirection: 'row', alignItems: 'center', paddingStart: spacing.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
});
