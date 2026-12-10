import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image } from 'react-native';

import { Body, Button, Card, Chips, ErrorText, Field, Screen } from '@/components/ui';
import { toMinor } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { EVENT_TYPES, type EventType } from '@/lib/types';

const DURATIONS = [
  { value: '0', label: 'No end date' },
  { value: '7', label: '7 days' },
  { value: '14', label: '14 days' },
  { value: '30', label: '30 days' },
  { value: '60', label: '60 days' },
];

export default function CreateEvent() {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [type, setType] = useState<EventType>('other');
  const [story, setStory] = useState('');
  const [goal, setGoal] = useState('');
  const [days, setDays] = useState('30');
  const [cover, setCover] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [needsName, setNeedsName] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase
      .from('profiles')
      .select('display_name')
      .maybeSingle()
      .then(({ data }) => {
        if (!data?.display_name) setNeedsName(true);
        else setDisplayName(data.display_name);
      });
  }, []);

  async function pickCover() {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [16, 9],
      quality: 0.7,
    });
    if (!result.canceled) setCover(result.assets[0]);
  }

  async function save() {
    setError(null);
    if (title.trim().length < 3) return setError('Give your event a title of at least 3 characters.');
    const goalMinor = goal.trim() ? toMinor(goal) : null;
    if (goal.trim() && goalMinor === null) return setError('Enter the goal as a number, for example 5000.');

    if (needsName && displayName.trim().length < 2) return setError('Enter your name so supporters know who is organising.');

    setBusy(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) throw new Error('You are signed out. Please sign in again.');

      if (needsName) {
        const named = await supabase.from('profiles').update({ display_name: displayName.trim() }).eq('id', uid);
        if (named.error) throw named.error;
      }

      let coverUrl: string | null = null;
      if (cover) {
        const bytes = await (await fetch(cover.uri)).arrayBuffer();
        const path = `${uid}/${Date.now()}.jpg`;
        const up = await supabase.storage.from('event-covers').upload(path, bytes, { contentType: 'image/jpeg' });
        if (up.error) throw up.error;
        coverUrl = supabase.storage.from('event-covers').getPublicUrl(path).data.publicUrl;
      }

      const endsAt = Number(days) > 0 ? new Date(Date.now() + Number(days) * 86_400_000).toISOString() : null;

      const { data, error } = await supabase
        .from('events')
        .insert({
          organiser_id: uid,
          title: title.trim(),
          type,
          story: story.trim() || null,
          goal_amount: goalMinor,
          cover_url: coverUrl,
          ends_at: endsAt,
        })
        .select('id')
        .single();
      if (error) throw error;

      router.replace(`/event/${data.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the event.');
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Card>
        {needsName && (
          <Field label="Your name (shown on the event page)" value={displayName} onChangeText={setDisplayName} maxLength={80} autoComplete="name" />
        )}
        <Field label="Title" value={title} onChangeText={setTitle} maxLength={120} placeholder="Ama's wedding" />
        <Body small muted>
          Type of event
        </Body>
        <Chips options={EVENT_TYPES} value={type} onChange={setType} />
        <Field
          label="Story (optional)"
          value={story}
          onChangeText={setStory}
          multiline
          maxLength={5000}
          placeholder="Tell people what this is for."
        />
        <Field
          label="Goal in GHS (optional)"
          value={goal}
          onChangeText={setGoal}
          keyboardType="decimal-pad"
          placeholder="5000"
        />
        <Body small muted>
          Contributions close after
        </Body>
        <Chips options={DURATIONS} value={days} onChange={setDays} />
      </Card>

      <Card>
        {cover && <Image source={{ uri: cover.uri }} style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 10 }} />}
        <Button label={cover ? 'Change cover photo' : 'Add a cover photo (optional)'} variant="secondary" onPress={pickCover} />
      </Card>

      <ErrorText>{error}</ErrorText>
      <Button label="Create event" onPress={save} busy={busy} />
    </Screen>
  );
}
