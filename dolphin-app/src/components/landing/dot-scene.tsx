import { type ReactNode, useRef } from 'react';

import { type Scene, type SceneType, useScene } from '@/components/landing/use-scene';
import { cn } from '@/components/ui/styles';

interface DotSceneProps {
  scene: SceneType<Scene>;
  stillAt?: number;
  className?: string;
  /** What lies on the picture. */
  children?: ReactNode;
}

/** A small picture made of dots, that moves for as long as it can be seen. */
export function DotScene({ scene, stillAt, className, children }: DotSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useScene(canvasRef, scene, { stillAt });

  return (
    <div aria-hidden="true" className={cn('relative', className)}>
      <canvas ref={canvasRef} className="absolute inset-0 size-full" />
      {children}
    </div>
  );
}
