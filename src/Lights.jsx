import { useEffect, useRef } from 'react'
import { useControls } from 'leva'
import useGame from './stores/useGame.jsx'
import { LEVELS } from './levels/index.js'
import { themeOf } from './levels/themes.js'

export default function Lights()
{
    const light = useRef()
    
    // Start from the level's theme; still tweakable in Leva
    const levelId = useGame((state) => state.levelId)
    const theme = themeOf(LEVELS, levelId)
    const [world_light, setLight] = useControls('lights', () => ({
        directional_color: theme.light.directional,
        ambient_color: theme.light.ambient,
        ambient_intensity: theme.light.ambientIntensity,
      }), [levelId])
    // Leva keeps the first level's values when the level changes, so set the
    // new theme's lights explicitly
    useEffect(() => {
        setLight({
            directional_color: theme.light.directional,
            ambient_color: theme.light.ambient,
            ambient_intensity: theme.light.ambientIntensity,
        })
    }, [levelId])


    return <>
        <directionalLight
            ref={light}
            color={world_light.directional_color}
            position={ [ 0, 10, 1 ] }
            intensity={ .5 }
            shadow-mapSize={ [ 1024, 1024 ] }
            shadow-camera-near={ 1 }
            shadow-camera-far={ 10 }
            shadow-camera-top={ 10 }
            shadow-camera-right={ 10 }
            shadow-camera-bottom={ - 10 }
            shadow-camera-left={ - 10 }
        />
        <ambientLight
         color={world_light.ambient_color} 
        intensity={world_light.ambient_intensity } />
    </>
}