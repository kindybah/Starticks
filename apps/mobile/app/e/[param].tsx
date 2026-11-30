import { Redirect, useLocalSearchParams } from 'expo-router';
import { idFromEventParam } from '@starticks/shared';

/**
 * Website-style event links (/e/{slug}-{id}?sc=…, the landing URL of sponsored clicks) open the event screen, keeping
 * the sponsored click id so the event screen can store it for attribution.
 */
export default function EventLink() {
  const { param, sc } = useLocalSearchParams<{ param: string; sc?: string }>();
  const id = idFromEventParam(param ?? '');
  return <Redirect href={{ pathname: '/event/[id]', params: sc ? { id, sc } : { id } }} />;
}
