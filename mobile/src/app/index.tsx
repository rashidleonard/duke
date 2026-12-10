import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Screen } from '@/components/ui';
import { formatMoney } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { colors, space } from '@/lib/theme';
import type { DukeEvent, EventTotals } from '@/lib/types';

const STATUS_LABEL: Record<DukeEvent['status'], string> = {
  draft: 'Draft',
  active: 'Live',
  closed: 'Closed',
  paused: 'Paused',
};

export default function MyEvents() {
  const router = useRouter();
  const [events, setEvents] = useState<DukeEvent[] | null>(null);
  const [totals, setTotals] = useState<Record<string, EventTotals>>({});
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        const [e, t] = await Promise.all([
          supabase.from('events').select('*').order('created_at', { ascending: false }),
          supabase.from('event_totals').select('*'),
        ]);
        if (cancelled) return;
        if (e.error || t.error) {
          setError((e.error ?? t.error)!.message);
          return;
        }
        setError(null);
        setEvents(e.data as DukeEvent[]);
        setTotals(Object.fromEntries((t.data as EventTotals[]).map((row) => [row.event_id, row])));
      })();
      return () => {
        cancelled = true;
      };
    }, []),
  );

  return (
    <Screen>
      <Button label="New event" onPress={() => router.push('/create')} />
      <ErrorText>{error}</ErrorText>

      {events?.length === 0 && (
        <Card>
          <Body>You have no events yet.</Body>
          <Body muted small>
            Create one, add where the money should go, then share the link.
          </Body>
        </Card>
      )}

      {events?.map((ev) => (
        <Pressable key={ev.id} onPress={() => router.push(`/event/${ev.id}`)}>
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}>
              <Text style={{ flex: 1, fontSize: 17, fontWeight: '700', color: colors.ink }}>{ev.title}</Text>
              <Text style={{ color: ev.status === 'active' ? colors.good : colors.muted, fontWeight: '600' }}>
                {STATUS_LABEL[ev.status]}
              </Text>
            </View>
            <Body muted>
              {formatMoney(totals[ev.id]?.raised ?? 0, ev.currency)}
              {ev.goal_amount ? ` of ${formatMoney(ev.goal_amount, ev.currency)}` : ' raised'}
            </Body>
          </Card>
        </Pressable>
      ))}

      <Button label="Payout account" variant="secondary" onPress={() => router.push('/payout')} />
      <Button label="Sign out" variant="secondary" onPress={() => supabase.auth.signOut()} />
    </Screen>
  );
}
