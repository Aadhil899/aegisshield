'use client'

import { ImageIcon, Mic } from 'lucide-react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { AudioShieldPanel } from './audio-shield-panel'
import { ImageShieldPanel } from './image-shield-panel'

export function ShieldTabs() {
  return (
    <Tabs defaultValue="image" className="flex flex-col gap-6">
      <TabsList aria-label="Media type">
        <TabsTrigger value="image" className="min-h-10 px-4">
          <ImageIcon aria-hidden="true" />
          Photo
        </TabsTrigger>
        <TabsTrigger value="audio" className="min-h-10 px-4">
          <Mic aria-hidden="true" />
          Voice
        </TabsTrigger>
      </TabsList>
      <TabsContent value="image" keepMounted>
        <ImageShieldPanel />
      </TabsContent>
      <TabsContent value="audio" keepMounted>
        <AudioShieldPanel />
      </TabsContent>
    </Tabs>
  )
}
