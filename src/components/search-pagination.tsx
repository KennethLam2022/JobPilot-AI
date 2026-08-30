type Props = {
  page: number;
  hasNext: boolean;
  loading: boolean;
  onPageChange: (page: number) => void;
};

export function SearchPagination({ page, hasNext, loading, onPageChange }: Props) {
  return <div className="form-actions search-pagination" aria-label="职位搜索分页">
    <button className="secondary" type="button" disabled={loading || page <= 1} onClick={() => onPageChange(page - 1)}>上一页</button>
    <span className="settings-help">第 {page} 页</span>
    <button className="secondary" type="button" disabled={loading || !hasNext} onClick={() => onPageChange(page + 1)}>下一页</button>
  </div>;
}
