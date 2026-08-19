import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from './supabaseClient';

// Helper to generate a unique 6-character uppercase room code
function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

export default function Home() {
  const [displayName, setDisplayName] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  // Create Room Handler
  const handleCreateRoom = async () => {
    if (!displayName.trim()) {
      setError('Please enter a display name');
      return;
    }
    setLoading(true);
    setError('');

    const newCode = generateRoomCode();

    try {
      // 1. Insert room into Supabase rooms table
      const { data: room, error: roomError } = await supabase
        .from('rooms')
        .insert({ room_code: newCode, status: 'waiting' })
        .select()
        .single();

      if (roomError) {
        if (roomError.message.includes('row-level security') || roomError.message.includes('policy')) {
          setError('Supabase RLS Error: Run the public access policy SQL snippet in your Supabase SQL Editor.');
        } else {
          setError(roomError.message);
        }
        setLoading(false);
        return;
      }

      if (!room) {
        setError('Failed to create room. Please try again.');
        setLoading(false);
        return;
      }

      // 2. Insert host player into Supabase players table
      const { data: playerData, error: playerError } = await supabase
        .from('players')
        .insert({
          room_id: room.id,
          display_name: displayName.trim(),
          is_host: true,
          is_ready: true,
          draft_order: 0,
        })
        .select()
        .single();

      if (playerError) {
        setError(playerError.message);
        setLoading(false);
        return;
      }

      // Save player ID in localStorage for match identification
      if (playerData) {
        localStorage.setItem('playerId', playerData.id);
      }

      navigate(`/room/${newCode}`);
    } catch (err) {
      setError(err.message || 'Failed to create room');
      setLoading(false);
    }
  };

  // Join Room Handler
  const handleJoinRoom = async () => {
    if (!displayName.trim()) {
      setError('Please enter a display name');
      return;
    }
    if (!roomCode.trim()) {
      setError('Please enter a room code');
      return;
    }
    setLoading(true);
    setError('');

    const cleanCode = roomCode.trim().toUpperCase();

    try {
      // Find room by room_code
      const { data: room, error: roomError } = await supabase
        .from('rooms')
        .select('*')
        .eq('room_code', cleanCode)
        .maybeSingle();

      if (roomError || !room) {
        setError(`Room "${cleanCode}" not found. Please verify your room code.`);
        setLoading(false);
        return;
      }

      // Insert join player into Supabase players table
      const { data: playerData, error: playerError } = await supabase
        .from('players')
        .insert({
          room_id: room.id,
          display_name: displayName.trim(),
          is_host: false,
          is_ready: true,
          draft_order: 1,
        })
        .select()
        .single();

      if (playerError) {
        setError(playerError.message);
        setLoading(false);
        return;
      }

      if (playerData) {
        localStorage.setItem('playerId', playerData.id);
      }

      navigate(`/room/${cleanCode}`);
    } catch (err) {
      setError(err.message || 'Failed to join room');
      setLoading(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#0f172a', color: '#ffffff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', fontFamily: 'sans-serif', padding: '1rem' }}>
      <div style={{ backgroundColor: '#1e293b', padding: '2.5rem', borderRadius: '16px', border: '1px solid #334155', width: '100%', maxWidth: '440px', boxShadow: '0 10px 30px rgba(0,0,0,0.5)' }}>
        <h1 style={{ margin: '0 0 0.5rem 0', textAlign: 'center', fontSize: '2.2rem', color: '#fef08a' }}>🔴 Checkers Arena</h1>
        <p style={{ margin: '0 0 1.8rem 0', textAlign: 'center', color: '#94a3b8', fontSize: '0.95rem' }}>Live Multiplayer Checkers Game</p>

        {error && (
          <div style={{ backgroundColor: '#450a0a', color: '#fca5a5', padding: '12px 14px', borderRadius: '8px', marginBottom: '1.2rem', fontSize: '0.88rem', border: '1px solid #991b1b', lineHeight: '1.4' }}>
            <strong>Error:</strong> {error}
          </div>
        )}

        <div style={{ marginBottom: '1.2rem' }}>
          <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.88rem', color: '#cbd5e1', fontWeight: 'bold' }}>Display Name</label>
          <input
            type="text"
            placeholder="Enter your name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            style={{ width: '100%', padding: '12px', borderRadius: '8px', border: '1px solid #475569', backgroundColor: '#0f172a', color: '#fff', fontSize: '1rem', boxSizing: 'border-box' }}
          />
        </div>

        <button
          onClick={handleCreateRoom}
          disabled={loading}
          style={{ width: '100%', padding: '14px', backgroundColor: '#22c55e', color: '#fff', border: 'none', borderRadius: '8px', fontSize: '1rem', fontWeight: 'bold', cursor: 'pointer', marginBottom: '1.5rem', boxShadow: '0 4px 12px rgba(34,197,94,0.3)' }}
        >
          {loading ? 'Creating Game...' : '➕ Create New Game Room'}
        </button>

        <div style={{ borderTop: '1px solid #334155', paddingTop: '1.5rem', marginTop: '0.5rem' }}>
          <label style={{ display: 'block', marginBottom: '6px', fontSize: '0.88rem', color: '#cbd5e1', fontWeight: 'bold' }}>Room Code to Join</label>
          <input
            type="text"
            placeholder="e.g. 3YVTEU"
            value={roomCode}
            onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
            style={{ width: '100%', padding: '12px', borderRadius: '8px', border: '1px solid #475569', backgroundColor: '#0f172a', color: '#fff', fontSize: '1rem', boxSizing: 'border-box', marginBottom: '1rem', textTransform: 'uppercase' }}
          />

          <button
            onClick={handleJoinRoom}
            disabled={loading}
            style={{ width: '100%', padding: '14px', backgroundColor: '#2563eb', color: '#fff', border: 'none', borderRadius: '8px', fontSize: '1rem', fontWeight: 'bold', cursor: 'pointer', boxShadow: '0 4px 12px rgba(37,99,235,0.3)' }}
          >
            {loading ? 'Joining Game...' : '🎮 Join Game Room'}
          </button>
        </div>
      </div>
    </div>
  );
}
