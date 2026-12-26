/** The server knows the same ids (`voices.ts` there). Each sample is that voice saying hello. */
export const VOICES = [
  { id: 'shubh', name: 'Shubh', isWoman: false, about: 'Warm and easygoing', sample: require('../../../assets/voices/shubh.mp3') },
  { id: 'rahul', name: 'Rahul', isWoman: false, about: 'Deep and calm', sample: require('../../../assets/voices/rahul.mp3') },
  { id: 'aayan', name: 'Aayan', isWoman: false, about: 'Bright and quick', sample: require('../../../assets/voices/aayan.mp3') },
  { id: 'ishita', name: 'Ishita', isWoman: true, about: 'Warm and low', sample: require('../../../assets/voices/ishita.mp3') },
  { id: 'simran', name: 'Simran', isWoman: true, about: 'Light and clear', sample: require('../../../assets/voices/simran.mp3') },
  { id: 'sanchita', name: 'Sanchita', isWoman: true, about: 'Lively', sample: require('../../../assets/voices/sanchita.mp3') },
] as const;
export type VoiceId = (typeof VOICES)[number]['id'];

export const PACES = [
  { value: 'relaxed', label: 'Relaxed' },
  { value: 'natural', label: 'Natural' },
  { value: 'quick', label: 'Quick' },
] as const;
export type Pace = (typeof PACES)[number]['value'];
