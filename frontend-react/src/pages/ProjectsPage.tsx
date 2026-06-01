import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Film, PanelsTopLeft } from 'lucide-react'
import { listProjects, listShots } from '../api/projects'

function ProjectCard({ projectId, title, description, count }: {
  projectId: string
  title: string
  description: string
  count: number
}) {
  const shotsQuery = useQuery({
    queryKey: ['shots', projectId],
    queryFn: () => listShots(projectId),
  })
  const firstShot = shotsQuery.data?.[0]

  return (
    <article className="project-card">
      <div className="project-cover">
        <PanelsTopLeft size={34} />
      </div>
      <div className="project-card-body">
        <h2>{title}</h2>
        <p>{description || '暂无描述'}</p>
        <div className="project-meta">
          <span>{count} 个镜头</span>
          {firstShot ? (
            <Link className="primary-button small" to={`/project/${projectId}/shot/${firstShot.id}`}>
              <Film size={14} />
              打开制作台
            </Link>
          ) : (
            <span className="muted">暂无镜头</span>
          )}
        </div>
      </div>
    </article>
  )
}

export function ProjectsPage() {
  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: listProjects,
  })

  return (
    <main className="page">
      <section className="page-heading">
        <div>
          <p className="eyebrow">V2 Foundation</p>
          <h1>项目总览</h1>
        </div>
        <p>保留 V1 数据，先用 React 跑通内网协同入口。</p>
      </section>

      {projectsQuery.isLoading ? (
        <div className="empty-state">正在读取项目...</div>
      ) : projectsQuery.data?.length ? (
        <div className="project-grid">
          {projectsQuery.data.map((project) => (
            <ProjectCard
              key={project.id}
              projectId={project.id}
              title={project.title}
              description={project.description}
              count={project.shot_count}
            />
          ))}
        </div>
      ) : (
        <div className="empty-state">还没有项目，请先在 V1 页面创建或解析剧本。</div>
      )}
    </main>
  )
}
