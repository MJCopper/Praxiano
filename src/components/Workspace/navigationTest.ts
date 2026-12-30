import { strict as assert } from 'node:assert'
import { visit, goBack, shortcut } from './navigation'
import { useCourse } from '../../store/curriculum'
import { useTraining } from '../../practice/training'
import { useStore } from '../../store'

export function runWorkspaceTest() {
  const initial = useStore.getState()
  const course = useCourse.getState()
  const training = useTraining.getState()
  try {
    assert.deepEqual(['1', '2', '3', '4', '5', '6', '7'].map(shortcut), [
      'today',
      'learn',
      'play',
      'practise',
      'exercises',
      'progress',
      'studio',
    ])
    useStore.setState({ playbackState: 'playing', currentTime: 4 })
    visit('today', '', true)
    assert.equal(useStore.getState().playbackState, 'paused')
    assert.equal(useStore.getState().currentTime, 4)
    visit('learn')
    useCourse.setState({ selected: 'test.mid', search: 'test' })
    visit('practice')
    useCourse.setState({ drillBar: 5 })
    goBack()
    assert.equal(useCourse.getState().drillBar, 0)
    assert.equal(useCourse.getState().page, 'practice')
    goBack()
    assert.equal(useCourse.getState().page, 'learn')
    assert.equal(useCourse.getState().search, 'test')
    useCourse.setState({activeBar:8})
    visit('exercises')
    useTraining.setState({started:true,calibrating:true})
    goBack()
    assert.equal(useTraining.getState().calibrating,false)
    assert.equal(useTraining.getState().started,true)
    goBack()
    assert.equal(useTraining.getState().started,false)
    assert.equal(useCourse.getState().page,'exercises')
    useCourse.setState({activeBar:1})
    goBack()
    assert.equal(useCourse.getState().activeBar,8)
    visit('practice')
    useCourse.setState({page:'learn', search:'other'})
    goBack()
    assert.equal(useCourse.getState().page,'today')
    visit('learn')
    useCourse.setState({selected:'test.mid'})
    visit('studio')
    visit('studio', 'arrange')
    goBack()
    assert.equal(useCourse.getState().tool, '')
    goBack()
    assert.equal(useCourse.getState().selected, 'test.mid')
    goBack()
    assert.equal(useCourse.getState().page, 'today')
    goBack()
    assert.equal(useTraining.getState().open, false)
    return 0
  } finally {
    visit('player')
    useStore.setState(initial)
    useCourse.setState(course)
    useTraining.setState(training)
  }
}
