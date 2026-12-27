import { useEffect, useState } from 'react';
import { Image, Linking, Platform, Pressable, View } from 'react-native';

import { MapFrame } from '@/components/chat/map-frame';
import { Icon } from '@/components/ui/icon';
import { cn } from '@/components/ui/styles';
import { Text } from '@/components/ui/text';
import { authorizedFetch } from '@/lib/authorized-fetch';
import type { PlacePreview, RoutePreview } from '@/lib/chat/types';
import { useAuth } from '@/providers/auth-provider';

interface PlacesPreviewProps {
  places?: PlacePreview[];
  route?: RoutePreview;
}

/** Compact inline map, place thumbnails, and route card matching Dolphin's chat card style. */
export function PlacesPreview({ places = [], route }: PlacesPreviewProps) {
  const { user } = useAuth();
  const [selectedIndex, setSelectedIndex] = useState(0);

  if (places.length === 0 && !route) return null;

  const focused = places[selectedIndex] ?? places[0];
  const hasCoords = focused && focused.lat !== null && focused.lng !== null;

  return (
    <View className="mt-1.5 w-full max-w-[520px] overflow-hidden rounded-2xl border border-border bg-card">
      {hasCoords && Platform.OS === 'web' ? (
        <View className="border-b border-border bg-muted">
          <MapFrame lat={focused.lat!} lng={focused.lng!} label={focused.name} />
        </View>
      ) : null}

      {route ? <RouteRow route={route} hasDivider={places.length > 0} /> : null}

      {places.map((place, index) => (
        <PlaceRow
          key={place.id}
          place={place}
          userId={user?.id ?? null}
          canSelect={places.length > 1 && Platform.OS === 'web'}
          isSelected={index === selectedIndex && places.length > 1}
          hasDivider={index > 0}
          onSelect={() => setSelectedIndex(index)}
        />
      ))}
    </View>
  );
}

function RouteRow({ route, hasDivider }: { route: RoutePreview; hasDivider: boolean }) {
  const meta = [route.distanceText, route.durationText, formatMode(route.travelMode)]
    .filter(Boolean)
    .join(' · ');

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Open directions from ${route.origin} to ${route.destination} in Google Maps`}
      onPress={() => openExternal(route.mapsUrl)}
      className={cn(
        'flex-row items-center gap-3 px-3.5 py-3 active:bg-accent/60 web:transition-colors web:hover:bg-accent/40',
        hasDivider && 'border-b border-border',
      )}>
      <View className="size-9 shrink-0 items-center justify-center rounded-[10px] border border-border bg-background">
        <Icon name="mapPin" size={16} className="text-muted-foreground" />
      </View>
      <View className="min-w-0 flex-1 gap-0.5">
        <Text variant="label" numberOfLines={1} className="web:wrap-anywhere">
          {route.origin} → {route.destination}
        </Text>
        {meta ? (
          <Text variant="note" tone="soft" numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
      <Icon name="arrowOut" size={14} className="shrink-0 text-muted-foreground" />
    </Pressable>
  );
}

function PlaceRow({
  place,
  userId,
  canSelect,
  isSelected,
  hasDivider,
  onSelect,
}: {
  place: PlacePreview;
  userId: string | null;
  canSelect: boolean;
  isSelected: boolean;
  hasDivider: boolean;
  onSelect: () => void;
}) {
  const rating =
    place.rating !== null
      ? `${place.rating.toFixed(1)}${place.ratingCount ? ` (${place.ratingCount.toLocaleString()})` : ''}`
      : null;

  return (
    <View
      className={cn(
        'flex-row items-center gap-2 pr-2.5',
        hasDivider && 'border-t border-border',
        isSelected && 'bg-accent/30',
      )}>
      <Pressable
        accessibilityRole={canSelect ? 'button' : 'link'}
        onPress={() => {
          if (canSelect) onSelect();
          else if (place.mapsUrl) openExternal(place.mapsUrl);
        }}
        className="min-w-0 flex-1 flex-row items-center gap-3 py-2.5 pl-3.5 pr-1 active:bg-accent/60 web:transition-colors web:hover:bg-accent/40">
        {place.photoRef && userId ? (
          <PlaceThumbnail userId={userId} photoRef={place.photoRef} name={place.name} />
        ) : (
          <View className="size-10 shrink-0 items-center justify-center rounded-[10px] border border-border bg-background">
            <Icon name="mapPin" size={16} className="text-muted-foreground" />
          </View>
        )}
        <View className="min-w-0 flex-1 gap-0.5">
          <View className="flex-row items-center gap-2">
            <Text variant="label" numberOfLines={1} className="min-w-0 shrink">
              {place.name}
            </Text>
            {rating ? (
              <Text variant="note" tone="soft" className="shrink-0 tabular-nums">
                ★ {rating}
              </Text>
            ) : null}
          </View>
          {place.address ? (
            <Text variant="note" tone="muted" numberOfLines={1}>
              {place.address}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {place.mapsUrl ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`Open ${place.name} in Google Maps`}
          hitSlop={8}
          onPress={() => openExternal(place.mapsUrl!)}
          className="size-7 shrink-0 items-center justify-center rounded-md active:bg-accent web:hover:bg-accent">
          <Icon name="arrowOut" size={14} className="text-muted-foreground" />
        </Pressable>
      ) : null}
    </View>
  );
}

function PlaceThumbnail({ userId, photoRef, name }: { userId: string; photoRef: string; name: string }) {
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    const controller = new AbortController();
    const params = new URLSearchParams({ ref: photoRef, maxWidth: '160' });

    authorizedFetch(userId, `/connectors/google_maps/photo?${params.toString()}`, {
      method: 'GET',
      signal: controller.signal,
    })
      .then((res) => res.blob())
      .then((blob) => {
        if (cancelled || !blob.type.startsWith('image/')) return;
        if (Platform.OS === 'web' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          objectUrl = URL.createObjectURL(blob);
          setUri(objectUrl);
          return;
        }
        const reader = new FileReader();
        reader.onloadend = () => {
          if (!cancelled && typeof reader.result === 'string') setUri(reader.result);
        };
        reader.readAsDataURL(blob);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
      controller.abort();
      if (objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [userId, photoRef]);

  if (failed || !uri) {
    return (
      <View className="size-10 shrink-0 items-center justify-center rounded-[10px] border border-border bg-background">
        <Icon name="mapPin" size={16} className="text-muted-foreground" />
      </View>
    );
  }

  return (
    <View className="size-10 shrink-0 overflow-hidden rounded-[10px] border border-border bg-muted">
      <Image
        source={{ uri }}
        accessibilityLabel={name}
        alt={name}
        resizeMode="cover"
        style={{ width: 40, height: 40 }}
        onError={() => setFailed(true)}
      />
    </View>
  );
}

function formatMode(mode: string | null): string | null {
  if (!mode) return null;
  const labels: Record<string, string> = {
    DRIVE: 'Drive',
    TWO_WHEELER: 'Two-wheeler',
    WALK: 'Walk',
    BICYCLE: 'Bike',
    TRANSIT: 'Transit',
  };
  return labels[mode] ?? null;
}

function openExternal(url: string) {
  if (!/^https:\/\//i.test(url)) return;
  void Linking.openURL(url).catch(() => {});
}
