export type EventType = 'wedding' | 'funeral' | 'birthday' | 'church' | 'school' | 'medical' | 'other';
export type EventStatus = 'draft' | 'active' | 'closed' | 'paused';

export const EVENT_TYPES: { value: EventType; label: string }[] = [
  { value: 'wedding', label: 'Wedding' },
  { value: 'funeral', label: 'Funeral' },
  { value: 'birthday', label: 'Birthday' },
  { value: 'church', label: 'Church' },
  { value: 'school', label: 'School' },
  { value: 'medical', label: 'Medical' },
  { value: 'other', label: 'Other' },
];

export type DukeEvent = {
  id: string;
  slug: string;
  title: string;
  type: EventType;
  story: string | null;
  cover_url: string | null;
  goal_amount: number | null;
  currency: string;
  ends_at: string | null;
  status: EventStatus;
  payout_account_id: string | null;
  created_at: string;
};

export type Contribution = {
  id: string;
  contributor_name: string | null;
  contributor_email: string | null;
  is_anonymous: boolean;
  amount: number;
  currency: string;
  message: string | null;
  status: 'pending' | 'paid' | 'failed' | 'refunded';
  paid_at: string | null;
  created_at: string;
};

export type PayoutAccount = {
  id: string;
  account_type: 'bank' | 'mobile_money';
  bank_name: string | null;
  account_name: string | null;
  account_last4: string | null;
};

export type EventTotals = { event_id: string; raised: number; contributor_count: number };
