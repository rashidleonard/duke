import * as Clipboard from 'expo-clipboard';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Share, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { Body, Button, Card, ErrorText, Screen } from '@/components/ui';
import { contributionsToCsv } from '@/lib/csv';
import { formatMoney } from '@/lib/money';
import { SITE_URL, supabase } from '@/lib/supabase';
import { colors, space } from '@/lib/theme';
import type { Contribution, DukeEvent, EventTotals } from '@/lib/types';

const DAY = 86_400_000;

export default function EventDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [event, setEvent] = useState<DukeEvent | null>(null);
  const [totals, setTotals] = useState<EventTotals | null>(null);
  const [rows, setRows] = useState<Contribution[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const [e, t, c] = await Promise.all([
      supabase.from('events').select('*').eq('id', id).single(),
      supabase.from('event_totals').select('*').eq('event_id', id).maybeSingle(),
      supabase
        .from('contributions')
        .select('*')
        .eq('event_id', id)
        .eq('status', 'paid')
        .order('paid_at', { ascending: false }),
    ]);
    if (e.error) return setError(e.error.message);
    if (c.error) return setError(c.error.message);
    setError(null);
    setEvent(e.data as DukeEvent);
    setTotals((t.data as EventTotals | null) ?? null);
    setRows(c.data as Contribution[]);
  }, [id]);

  useEffect(() => {
    load();
    const channel = supabase
      .channel(`event-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contributions', filter: `event_id=eq.${id}` }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [id, load]);

  async function update(patch: Partial<DukeEvent>) {
    setBusy(true);
    setError(null);
    const { error } = await supabase.from('events').update(patch).eq('id', id);
    if (error) setError(error.message);
    await load();
    setBusy(false);
  }

  async function publish() {
    if (!event) return;
    setBusy(true);
    setError(null);
    const { data: payout } = await supabase.from('payout_accounts').select('id').maybeSingle();
    if (!payout) {
      setBusy(false);
      Alert.alert('Add a payout account first', 'Tell Duke where contributions should be paid before going live.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Add account', onPress: () => router.push('/payout') },
      ]);
      return;
    }
    await update({ status: 'active', payout_account_id: payout.id });
  }

  function confirmClose() {
    Alert.alert('Close this event?', 'People will no longer be able to contribute. You can reopen it later.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Close event', style: 'destructive', onPress: () => update({ status: 'closed' }) },
    ]);
  }

  function extend() {
    const base = event?.ends_at && new Date(event.ends_at).getTime() > Date.now() ? new Date(event.ends_at).getTime() : Date.now();
    update({ ends_at: new Date(base + 14 * DAY).toISOString(), status: 'active' });
  }

  function confirmDelete() {
    Alert.alert('Delete this draft?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.from('events').delete().eq('id', id);
          if (error) setError(error.message);
          else router.replace('/');
        },
      },
    ]);
  }

  if (!event) {
    return (
      <Screen>
        <ErrorText>{error}</ErrorText>
        {!error && <Body muted>Loading…</Body>}
      </Screen>
    );
  }

  const link = `${SITE_URL}/e/${event.slug}`;
  const raised = totals?.raised ?? 0;
  const progress = event.goal_amount ? Math.min(1, raised / event.goal_amount) : null;
  const live = event.status === 'active';

  async function exportCsv() {
    await Share.share({ title: `${event?.title} contributions`, message: contributionsToCsv(rows) });
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: event.title }} />

      <Card>
        <Text style={{ fontSize: 32, fontWeight: '800', color: colors.ink }}>{formatMoney(raised, event.currency)}</Text>
        <Body muted>
          {event.goal_amount ? `of ${formatMoney(event.goal_amount, event.currency)} · ` : ''}
          {totals?.contributor_count ?? 0} contributions
        </Body>
        {progress !== null && (
          <View style={{ height: 10, backgroundColor: colors.line, borderRadius: 999, overflow: 'hidden' }}>
            <View style={{ width: `${progress * 100}%`, height: '100%', backgroundColor: colors.good }} />
          </View>
        )}
        <Body small muted>
          {live ? 'Live' : event.status === 'draft' ? 'Draft: not visible to anyone yet' : 'Closed'}
          {event.ends_at ? ` · ends ${new Date(event.ends_at).toLocaleDateString()}` : ''}
        </Body>
      </Card>

      <ErrorText>{error}</ErrorText>

      {event.status === 'draft' && <Button label="Publish event" onPress={publish} busy={busy} />}
      {live && <Button label="Close event" variant="secondary" onPress={confirmClose} disabled={busy} />}
      {event.status === 'closed' && <Button label="Reopen for 14 more days" onPress={extend} busy={busy} />}
      {live && event.ends_at && <Button label="Extend by 14 days" variant="secondary" onPress={extend} disabled={busy} />}

      {live && SITE_URL ? (
        <Card>
          <Body>Share this link</Body>
          <View style={{ alignItems: 'center', paddingVertical: space.sm }}>
            <QRCode value={link} size={180} />
          </View>
          <Body small muted>
            {link}
          </Body>
          <Button
            label="Share link"
            onPress={() => Share.share({ message: `${event.title}\n${link}` })}
          />
          <Button
            label={copied ? 'Copied' : 'Copy link'}
            variant="secondary"
            onPress={async () => {
              await Clipboard.setStringAsync(link);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
          />
        </Card>
      ) : live ? (
        <Card>
          <Body small muted>
            Set EXPO_PUBLIC_SITE_URL to show the share link and QR code.
          </Body>
        </Card>
      ) : null}

      <Card>
        <Body>Contributions</Body>
        {rows.length === 0 && <Body muted small>Nothing yet. Contributions appear here as they arrive.</Body>}
        {rows.map((r) => (
          <View key={r.id} style={{ gap: 2, paddingVertical: space.xs }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ color: colors.ink, flex: 1 }}>
                {r.is_anonymous ? 'Anonymous' : r.contributor_name || 'Someone'}
              </Text>
              <Text style={{ color: colors.ink, fontWeight: '700' }}>{formatMoney(r.amount, r.currency)}</Text>
            </View>
            {r.message ? <Body small muted>{r.message}</Body> : null}
          </View>
        ))}
        {rows.length > 0 && <Button label="Export as CSV" variant="secondary" onPress={exportCsv} />}
      </Card>

      {event.status === 'draft' && <Button label="Delete draft" variant="danger" onPress={confirmDelete} />}
    </Screen>
  );
}
