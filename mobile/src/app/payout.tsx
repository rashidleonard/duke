import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

import { Body, Button, Card, Chips, ErrorText, Field, Screen } from '@/components/ui';
import { callFunction, supabase } from '@/lib/supabase';
import type { PayoutAccount } from '@/lib/types';

type Bank = { name: string; code: string; type: string };

export default function Payout() {
  const router = useRouter();
  const [banks, setBanks] = useState<Bank[]>([]);
  const [saved, setSaved] = useState<PayoutAccount | null>(null);
  const [kind, setKind] = useState<'bank' | 'mobile_money'>('mobile_money');
  const [bankCode, setBankCode] = useState('');
  const [number, setNumber] = useState('');
  const [holder, setHolder] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase
      .from('payout_accounts')
      .select('id, account_type, bank_name, account_name, account_last4')
      .maybeSingle()
      .then(({ data }) => setSaved(data as PayoutAccount | null));
    callFunction<{ banks: Bank[] }>('banks')
      .then((r) => setBanks(r.banks))
      .catch((e: Error) => setError(e.message));
  }, []);

  const options = banks
    .filter((b) => (kind === 'mobile_money' ? b.type.toLowerCase().includes('mobile') : !b.type.toLowerCase().includes('mobile')))
    .map((b) => ({ value: b.code, label: b.name }));

  async function checkName() {
    setError(null);
    setHolder(null);
    setBusy(true);
    try {
      const r = await callFunction<{ account_name: string }>('banks', {
        query: { bank_code: bankCode, account_number: number.trim() },
      });
      setHolder(r.account_name);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not check the account.');
    }
    setBusy(false);
  }

  async function save() {
    setError(null);
    setBusy(true);
    try {
      const bank = banks.find((b) => b.code === bankCode);
      const row = await callFunction<PayoutAccount>('payout-account', {
        method: 'POST',
        body: { bank_code: bankCode, bank_name: bank?.name, account_number: number.trim(), account_type: kind },
      });
      setSaved(row);
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the account.');
      setBusy(false);
    }
  }

  return (
    <Screen>
      {saved && (
        <Card>
          <Body>Current payout account</Body>
          <Body muted>
            {saved.account_name} · {saved.bank_name} · ••••{saved.account_last4}
          </Body>
        </Card>
      )}

      <Card>
        <Body>{saved ? 'Change where contributions are paid' : 'Where should contributions be paid?'}</Body>
        <Chips
          options={[
            { value: 'mobile_money', label: 'Mobile money' },
            { value: 'bank', label: 'Bank account' },
          ]}
          value={kind}
          onChange={(k) => {
            setKind(k);
            setBankCode('');
            setHolder(null);
          }}
        />
        <Chips options={options} value={bankCode} onChange={(c) => { setBankCode(c); setHolder(null); }} />
        <Field
          label={kind === 'mobile_money' ? 'Mobile money number' : 'Account number'}
          value={number}
          onChangeText={(t) => { setNumber(t.replace(/\D/g, '')); setHolder(null); }}
          keyboardType="number-pad"
        />
        {holder && <Body>Account name: {holder}</Body>}
        <ErrorText>{error}</ErrorText>
        {holder ? (
          <Button label="Yes, that is me. Save" onPress={save} busy={busy} />
        ) : (
          <Button label="Check account name" onPress={checkName} busy={busy} disabled={!bankCode || number.length < 6} />
        )}
        <Body small muted>
          Duke does not store your full account number.
        </Body>
      </Card>
    </Screen>
  );
}
