'use client';
import React, { useState, useEffect, useRef } from 'react';
import * as THREE from 'three';

const SuperstackGame = () => {
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  type Block = {
    mesh: THREE.Mesh,
    width: number | undefined,
    depth: number | undefined,
    x: number,
    y: number
  };
  const stackRef = useRef<Block[]>([]);
  const currentBlockRef = useRef<THREE.Mesh | null>(null);
  const animationIdRef = useRef<number | null>(null);
  const directionRef = useRef(1);
  
  const [score, setScore] = useState(0);
  const [gameState, setGameState] = useState('playing');
  const [speed] = useState(0.06);
  const [direction, setDirection] = useState('x'); // 'x' or 'z'

  const BLOCK_HEIGHT = 0.8;
  const INITIAL_WIDTH = 5;
  const INITIAL_DEPTH = 5;
  const MOVE_RANGE = 6;

  useEffect(() => {
    if (!mountRef.current) return;

    // Scene setup
    const scene = new THREE.Scene();
    const gradient = document.createElement('canvas');
    gradient.width = 2;
    gradient.height = 512;
    const ctx = gradient.getContext('2d');
    if (ctx) {
      const grd = ctx.createLinearGradient(0, 0, 0, 512);
      grd.addColorStop(0, '#667eea');
      grd.addColorStop(1, '#764ba2');
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, 2, 512);
    }
    
    const texture = new THREE.CanvasTexture(gradient);
    scene.background = texture;
    scene.fog = new THREE.Fog(0x667eea, 30, 80);
    sceneRef.current = scene;

    // Camera setup
    const camera = new THREE.PerspectiveCamera(
      45,
      window.innerWidth / window.innerHeight,
      0.1,
      1000
    );
    camera.position.set(12, 12, 12);
    camera.lookAt(0, 0, 0);
    cameraRef.current = camera;

    // Renderer setup
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    mountRef.current.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Lights
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.8);
    scene.add(ambientLight);

    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.7);
    directionalLight.position.set(15, 25, 15);
    directionalLight.castShadow = true;
    directionalLight.shadow.camera.left = -20;
    directionalLight.shadow.camera.right = 20;
    directionalLight.shadow.camera.top = 20;
    directionalLight.shadow.camera.bottom = -20;
    directionalLight.shadow.camera.near = 0.1;
    directionalLight.shadow.camera.far = 100;
    directionalLight.shadow.mapSize.width = 2048;
    directionalLight.shadow.mapSize.height = 2048;
    scene.add(directionalLight);

    const hemisphereLight = new THREE.HemisphereLight(0xffffbb, 0x080820, 0.5);
    scene.add(hemisphereLight);

    // Base pillar - taller and thicker
    const pillarGeometry = new THREE.CylinderGeometry(3, 3.5, 30, 12);
    const pillarMaterial = new THREE.MeshStandardMaterial({ 
      color: 0x0a0a15,
      roughness: 0.7,
      metalness: 0.3
    });
    const pillar = new THREE.Mesh(pillarGeometry, pillarMaterial);
    pillar.position.y = -15;
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    scene.add(pillar);

    // Stars
    const starsGeometry = new THREE.BufferGeometry();
    const starsMaterial = new THREE.PointsMaterial({ 
      color: 0xffffff, 
      size: 0.2,
      transparent: true,
      opacity: 0.9
    });
    const starsVertices = [];
    for (let i = 0; i < 1000; i++) {
      const x = (Math.random() - 0.5) * 200;
      const y = (Math.random() - 0.5) * 200;
      const z = (Math.random() - 0.5) * 200;
      starsVertices.push(x, y, z);
    }
    starsGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starsVertices, 3));
    const stars = new THREE.Points(starsGeometry, starsMaterial);
    scene.add(stars);

    // Initial blocks
    addBlock(0, 0, INITIAL_WIDTH, INITIAL_DEPTH, true);
    addBlock(-MOVE_RANGE, BLOCK_HEIGHT, INITIAL_WIDTH, INITIAL_DEPTH, false);

    // Handle resize
    const handleResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    };
    window.addEventListener('resize', handleResize);

    // Animation loop
    const animate = () => {
      animationIdRef.current = requestAnimationFrame(animate);
      
      if (currentBlockRef.current && gameState === 'playing') {
        currentBlockRef.current.position.x += speed * directionRef.current;
        
        if (currentBlockRef.current.position.x >= MOVE_RANGE) {
          currentBlockRef.current.position.x = MOVE_RANGE;
          directionRef.current = -1;
        } else if (currentBlockRef.current.position.x <= -MOVE_RANGE) {
          currentBlockRef.current.position.x = -MOVE_RANGE;
          directionRef.current = 1;
        }
      }

      stars.rotation.y += 0.0001;

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      window.removeEventListener('resize', handleResize);
      if (animationIdRef.current) {
        cancelAnimationFrame(animationIdRef.current);
      }
      if (mountRef.current && renderer.domElement) {
        mountRef.current.removeChild(renderer.domElement);
      }
      renderer.dispose();
    };
  }, [gameState, speed]);

  const addBlock = (x: number, y: number, width: number | undefined, depth: number | undefined, isBase = false) => {
    const scene = sceneRef.current;
    if (!scene) return;

    const colors = [0x6dd5ed, 0xff6b9d, 0xc471f5, 0xfeca57, 0x48dbfb, 0xff9ff3];
    const color = colors[Math.floor(Math.random() * colors.length)];

    const geometry = new THREE.BoxGeometry(width, BLOCK_HEIGHT, depth);
    const material = new THREE.MeshStandardMaterial({ 
      color: color,
      roughness: 0.3,
      metalness: 0.4,
      emissive: color,
      emissiveIntensity: 0.1
    });
    const block = new THREE.Mesh(geometry, material);
    block.position.set(x, y, 0);
    block.castShadow = true;
    block.receiveShadow = true;
    
    // Add glowing edges
    const edges = new THREE.EdgesGeometry(geometry);
    const lineMaterial = new THREE.LineBasicMaterial({ 
      color: 0xffffff, 
      opacity: 0.7, 
      transparent: true,
      linewidth: 2
    });
    const lines = new THREE.LineSegments(edges, lineMaterial);
    block.add(lines);

    scene.add(block);

    if (isBase) {
      stackRef.current.push({ mesh: block, width, depth, x, y });
    } else {
      currentBlockRef.current = block;
    }

    return block;
  };

  const dropBlock = () => {
    if (!currentBlockRef.current || stackRef.current.length === 0 || gameState !== 'playing') return;

    const currentBlock = currentBlockRef.current;
    const lastBlock = stackRef.current[stackRef.current.length - 1];

    const currentX = currentBlock.position.x;
    const lastX = lastBlock.x;
    // Get current block width using bounding box
    currentBlock.geometry.computeBoundingBox();
    const boundingBox = currentBlock.geometry.boundingBox;
    const currentWidth = boundingBox ? boundingBox.max.x - boundingBox.min.x : 0;
    const lastWidth = lastBlock.width ?? 0;

    if (lastWidth === 0) {
      setGameState('gameover');
      return;
    }

    const overlapStartX = Math.max(currentX - currentWidth / 2, lastX - lastWidth / 2);
    const overlapEndX = Math.min(currentX + currentWidth / 2, lastX + lastWidth / 2);
    const overlapWidth = overlapEndX - overlapStartX;

    // Allow very thin blocks - only fail if overlap is less than 0.05
    if (overlapWidth <= 0.05) {
      setGameState('gameover');
      return;
    }

    const newWidth = overlapWidth;
    const newDepth = lastBlock.depth;
    const newX = (overlapStartX + overlapEndX) / 2;
    const newY = lastBlock.y + BLOCK_HEIGHT;

    // Update current block geometry and position to match the overlap
    const newGeometry = new THREE.BoxGeometry(newWidth, BLOCK_HEIGHT, newDepth);
    currentBlock.geometry.dispose();
    currentBlock.geometry = newGeometry;
    currentBlock.position.x = newX;
    currentBlock.position.y = newY;

    // Update edges
    currentBlock.children.forEach(child => {
      if (child instanceof THREE.LineSegments) {
        child.geometry.dispose();
        child.geometry = new THREE.EdgesGeometry(newGeometry);
      }
    });

    // Add to stack
    stackRef.current.push({ 
      mesh: currentBlock, 
      width: newWidth, 
      depth: newDepth, 
      x: newX, 
      y: newY 
    });

    // Update score
    setScore(prev => prev + 1);

    // Smooth camera follow
    const targetY = newY + 8;
    if (cameraRef.current && cameraRef.current.position.y < targetY) {
      const smoothFollow = () => {
        if (cameraRef.current) {
          const currentY = cameraRef.current.position.y;
          const diff = targetY - currentY;
          if (Math.abs(diff) > 0.05) {
            cameraRef.current.position.y += diff * 0.1;
            cameraRef.current.lookAt(0, newY - 3, 0);
            requestAnimationFrame(smoothFollow);
          }
        }
      };
      smoothFollow();
    }

    // Create next moving block
    const startX = directionRef.current === 1 ? -MOVE_RANGE : MOVE_RANGE;
    directionRef.current *= -1;
    
    setTimeout(() => {
      addBlock(startX, newY + BLOCK_HEIGHT, newWidth, newDepth, false);
    }, 200);

    // Remove reference to current block since it's now in stack
    currentBlockRef.current = null;
  };

  useEffect(() => {
    const handleKeyPress = (e: { code: string; preventDefault: () => void; }) => {
      if (e.code === 'Space' && gameState === 'playing') {
        e.preventDefault();
        dropBlock();
      }
    };

    const handleClick = () => {
      if (gameState === 'playing') {
        dropBlock();
      }
    };

    window.addEventListener('keydown', handleKeyPress);
    window.addEventListener('click', handleClick);
    window.addEventListener('touchstart', handleClick);
    
    return () => {
      window.removeEventListener('keydown', handleKeyPress);
      window.removeEventListener('click', handleClick);
      window.removeEventListener('touchstart', handleClick);
    };
  }, [gameState]);

  const restartGame = () => {
    // Clear scene
    stackRef.current.forEach(block => {
      if (sceneRef.current) {
        sceneRef.current.remove(block.mesh);
      }
      block.mesh.geometry.dispose();
      if (Array.isArray(block.mesh.material)) {
        block.mesh.material.forEach(mat => {
          if ('dispose' in mat && typeof mat.dispose === 'function') {
            mat.dispose();
          }
        });
      } else {
        block.mesh.material.dispose();
      }
    });
    if (currentBlockRef.current) {
      if (sceneRef.current) {
        sceneRef.current.remove(currentBlockRef.current);
      }
      currentBlockRef.current.geometry.dispose();
      if (Array.isArray(currentBlockRef.current.material)) {
        currentBlockRef.current.material.forEach(mat => {
          if ('dispose' in mat && typeof mat.dispose === 'function') {
            mat.dispose();
          }
        });
      } else {
        currentBlockRef.current.material.dispose();
      }
    }
    stackRef.current = [];
    currentBlockRef.current = null;

    // Reset camera
    if (cameraRef.current) {
      cameraRef.current.position.set(12, 12, 12);
      cameraRef.current.lookAt(0, 0, 0);
    }

    // Reset state
    setScore(0);
    directionRef.current = 1;
    setGameState('playing');

    // Add initial blocks
    addBlock(0, 0, INITIAL_WIDTH, INITIAL_DEPTH, true);
    addBlock(-MOVE_RANGE, BLOCK_HEIGHT, INITIAL_WIDTH, INITIAL_DEPTH, false);
  };

  return (
    <div className="relative w-full h-screen overflow-hidden">
      <div ref={mountRef} className="w-full h-full" />
      
      {/* Score */}
      <div className="absolute top-10 left-1/2 transform -translate-x-1/2 z-10">
        <div className="text-white text-8xl font-black tracking-tight" style={{ 
          textShadow: '0 0 40px rgba(255,255,255,0.5), 0 8px 30px rgba(0,0,0,0.8)' 
        }}>
          {score}
        </div>
      </div>

      {/* Instructions */}
      {gameState === 'playing' && (
        <div className="absolute bottom-10 left-1/2 transform -translate-x-1/2 z-10 text-center">
          <div className="bg-black/40 backdrop-blur-md border border-white/30 rounded-2xl px-8 py-5 shadow-2xl">
            <p className="text-white text-2xl font-bold mb-1">
              Click or Press SPACE
            </p>
            <p className="text-purple-200 text-base">Stack as high as you can!</p>
          </div>
        </div>
      )}

      {/* Game Over */}
      {gameState === 'gameover' && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/75 backdrop-blur-sm z-20">
          <div className="text-center p-12 bg-gradient-to-br from-purple-900/95 to-pink-900/95 rounded-3xl border-2 border-white/30 shadow-2xl max-w-md">
            <h2 className="text-7xl font-black mb-8 text-white drop-shadow-lg">
              Game Over!
            </h2>
            <div className="mb-10">
              <p className="text-white/80 text-2xl mb-3">Final Score</p>
              <p className="text-6xl font-black text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-purple-400">
                {score}
              </p>
            </div>
            <button
              onClick={restartGame}
              className="bg-gradient-to-r from-blue-500 to-purple-500 hover:from-blue-600 hover:to-purple-600 text-white px-12 py-5 rounded-2xl font-bold text-2xl transition-all transform hover:scale-105 active:scale-95 shadow-2xl"
            >
              Play Again
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default SuperstackGame;