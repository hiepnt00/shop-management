import { useEffect, useId, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { z } from "zod";
import { ApiError, api, usePagedList, useRead, useWrite } from "../lib/api";
import {
  optionalText,
  optionalWholeNumber,
  requiredText,
  useFormValidation,
} from "../lib/form-validation";
import { Empty, Field, Load, Panel, Save, Table } from "../components/common";
import {
  ListPagination,
  ListSearch,
  useListControls,
} from "../components/ListControls";
import { ProductThumbnail } from "../components/ProductThumbnail";
import { useConfirm } from "../components/ConfirmDialog";
import {
  VariantGallery,
  type GalleryImage,
} from "../components/VariantGallery";
import { skuVariantLabel } from "../lib/sku-label";
import { Button } from "../components/ui/button";
import type { Product, Sku, SkuImage } from "../types";

const variantFields = z.object({
  color: optionalText("Màu", 120),
  size: optionalText("Kích cỡ", 120),
  defaultSalePrice: optionalWholeNumber("Giá bán"),
});
const httpUrl = z
  .string()
  .url()
  .regex(/^https?:\/\//i);
const productFields = z.object({
  name: requiredText("Tên sản phẩm", 200),
  category: optionalText("Danh mục", 200),
  productUrl: optionalText("Liên kết sản phẩm", 2048)
    .refine((value) => !value || httpUrl.safeParse(value).success, {
      message: "Nhập liên kết bắt đầu bằng http:// hoặc https://.",
    })
    .transform((value) => value || null),
  skus: z
    .array(variantFields)
    .min(1, "Thêm ít nhất một biến thể.")
    .max(500, "Chỉ được thêm tối đa 500 biến thể.")
    .superRefine((variants, context) => {
      const combinations = new Set<string>();
      variants.forEach(({ color, size }, index) => {
        const key = JSON.stringify([color, size]);
        if (combinations.has(key)) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: [index, "color"],
            message: "Màu và kích cỡ đã trùng với một biến thể khác.",
          });
        }
        combinations.add(key);
      });
    }),
});

type Variant = Pick<Sku, "color" | "size"> & {
  key: string;
  id?: string;
  defaultSalePrice?: number | string;
  images: GalleryImage[];
  originalImages?: SkuImage[];
  galleryChanged?: boolean;
};
const variant = (key: string): Variant => ({
  key,
  color: "",
  size: "",
  defaultSalePrice: "",
  images: [],
});

type StagedFiles = WeakMap<File, { token: string; expiresAt: number }>;

async function prepareVariant(
  variant: Variant,
  values: z.output<typeof variantFields>,
  staged: StagedFiles,
) {
  const { id, images, originalImages } = variant;
  const fields = {
    id,
    ...values,
    defaultSalePrice: values.defaultSalePrice ?? (id ? 0 : undefined),
  };
  if (!variant.galleryChanged) return fields;
  const gallery = [];
  for (const image of images) {
    if ("existing" in image) {
      gallery.push({ position: image.position, imageId: image.existing.id });
    } else {
      let entry = staged.get(image.file);
      if (!entry || entry.expiresAt <= Date.now()) {
        const body = new FormData();
        body.set("file", image.file);
        const { uploadToken } = await api<{ uploadToken: string }>(
          "/product-image-staging",
          "POST",
          body,
        );
        entry = { token: uploadToken, expiresAt: Date.now() + 59 * 60_000 };
        staged.set(image.file, entry);
      }
      gallery.push({ position: image.position, uploadToken: entry.token });
    }
  }
  return { ...fields, images: gallery, expectedImages: originalImages };
}

function Form({ product, close }: { product?: Product; close: () => void }) {
  const confirm = useConfirm();
  const formId = useId();
  const { errors, validate } = useFormValidation();
  const nextKey = useRef(0);
  const staged = useRef<StagedFiles>(new WeakMap());
  const [name, setName] = useState(product?.name || ""),
    [category, setCategory] = useState(product?.category || ""),
    [url, setUrl] = useState(product?.productUrl || "");
  const [variants, setVariants] = useState<Variant[]>(() =>
    product?.skus.length
      ? product.skus.map((sku) => ({
          ...sku,
          key: sku.id,
          originalImages: sku.images ?? [],
          images: (sku.images ?? []).map((existing) => ({
            position: existing.position,
            existing,
          })),
        }))
      : [variant("new-0")],
  );
  const w = useWrite(close),
    del = useWrite(close);
  const update = (key: string, values: Partial<Variant>) =>
    setVariants((entries) =>
      entries.map((entry) =>
        entry.key === key ? { ...entry, ...values } : entry,
      ),
    );
  const busy = w.isPending || del.isPending;
  return (
    <Panel
      title={product ? "Sửa sản phẩm" : "Thêm sản phẩm"}
      preventFileDrop
      onClose={() => {
        if (!busy) close();
      }}
      footer={<Save form={formId} busy={busy} />}
    >
      <form
        id={formId}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const values = validate(
            productFields,
            { name, category, productUrl: url, skus: variants },
            e.currentTarget,
          );
          if (!values) return;
          const { skus: validVariants, ...fields } = values;
          w.mutate(
            {
              path: product ? "/products/" + product.id : "/products",
              method: product ? "PATCH" : "POST",
              prepareBody: async () => {
                const skus = [];
                for (const [index, entry] of variants.entries()) {
                  skus.push(
                    await prepareVariant(
                      entry,
                      validVariants[index],
                      staged.current,
                    ),
                  );
                }
                return { ...fields, skus };
              },
            },
            {
              onError(error) {
                if (
                  error instanceof ApiError &&
                  error.code === "IMAGE_UPLOAD_UNAVAILABLE"
                )
                  staged.current = new WeakMap();
              },
            },
          );
        }}
      >
        <fieldset className="catalog-fields" disabled={busy}>
          <Field
            label="Tên sản phẩm"
            required
            value={name}
            change={setName}
            error={errors.name}
          />
          <Field
            label="Danh mục"
            value={category}
            change={setCategory}
            error={errors.category}
          />
          <Field
            label="Liên kết sản phẩm"
            type="url"
            value={url}
            change={setUrl}
            error={errors.productUrl}
          />
          <h3>Biến thể</h3>
          <p className="muted">
            Ảnh đầu tiên của mỗi biến thể là ảnh đại diện. Ảnh được lưu cùng sản
            phẩm.
          </p>
          {errors.skus && (
            <p className="field-error" role="alert">
              {errors.skus}
            </p>
          )}
          {variants.map((v, index) => (
            <div className="line variant-editor" key={v.key}>
              <div className="fields">
                <Field
                  label="Màu"
                  value={v.color || ""}
                  change={(color) => update(v.key, { color })}
                  error={errors[`skus.${index}.color`]}
                />
                <Field
                  label="Kích cỡ"
                  value={v.size || ""}
                  change={(size) => update(v.key, { size })}
                  error={errors[`skus.${index}.size`]}
                />
                <Field
                  label="Giá bán (₫)"
                  type="number"
                  min={0}
                  value={v.defaultSalePrice ?? ""}
                  change={(defaultSalePrice) =>
                    update(v.key, { defaultSalePrice })
                  }
                  error={errors[`skus.${index}.defaultSalePrice`]}
                />
              </div>
              <VariantGallery
                images={v.images}
                label={skuVariantLabel(v)}
                disabled={busy}
                onChange={(images) =>
                  update(v.key, { images, galleryChanged: true })
                }
              />
              {!v.id && variants.length > 1 && (
                <Button
                  variant="ghost"
                  onClick={() =>
                    setVariants(variants.filter((entry) => entry.key !== v.key))
                  }
                >
                  Bỏ biến thể
                </Button>
              )}
            </div>
          ))}
          <Button
            variant="outline"
            onClick={() =>
              setVariants([...variants, variant("new-" + ++nextKey.current)])
            }
          >
            <Plus size={15} />
            Thêm biến thể
          </Button>
        </fieldset>
        <Load loading={false} error={w.error || del.error} />
      </form>
      {product && (
        <Button
          variant="danger"
          disabled={busy}
          onClick={async () => {
            if (
              await confirm({
                title: "Ẩn sản phẩm",
                description: `Ẩn ${product.name} khỏi danh mục đang bán?`,
                confirmLabel: "Ẩn sản phẩm",
                danger: true,
              })
            )
              del.mutate({
                path: "/products/" + product.id,
                method: "DELETE",
              });
          }}
        >
          Xóa sản phẩm
        </Button>
      )}
    </Panel>
  );
}
function Edit({ id, close }: { id: string; close: () => void }) {
  const q = useRead<Product>("/products/" + id, true);
  const [initial, setInitial] = useState<Product>();
  useEffect(() => {
    if (q.isFetchedAfterMount && q.isSuccess)
      setInitial((current) => current ?? q.data);
  }, [q.data, q.isFetchedAfterMount, q.isSuccess]);
  return initial ? (
    <Form product={initial} close={close} />
  ) : (
    <Panel title="Sản phẩm" onClose={close} preventFileDrop>
      <Load loading={!q.error} error={q.error} />
    </Panel>
  );
}
export function Catalog() {
  const [edit, setEdit] = useState("");
  const { page, setPage, pageSize, setPageSize, search, setSearch, keyword } =
    useListControls();
  const q = usePagedList<Product>(
    "/products?q=" + encodeURIComponent(keyword),
    { page, pageSize, catalog: true },
  );
  const list = q.data?.items;
  return (
    <>
      <div className="toolbar">
        <ListSearch
          label="Tìm sản phẩm"
          placeholder="Tìm theo tên, danh mục hoặc biến thể…"
          value={search}
          onChange={setSearch}
        />
        <Button onClick={() => setEdit("new")}>
          <Plus size={16} />
          Thêm sản phẩm
        </Button>
      </div>
      <Load loading={q.isPending} error={q.error} />
      {!!list?.length && (
        <Table heads={["Sản phẩm", "Mã sản phẩm", "Danh mục", "SKU", ""]}>
          {list.map((p) => (
            <tr key={p.id}>
              <td>
                <div className="flex gap-3 items-center">
                  <ProductThumbnail
                    src={p.skus[0]?.images?.[0]?.publicUrl}
                    label={p.name}
                  />
                  <b>{p.name}</b>
                </div>
              </td>
              <td>{p.code}</td>
              <td>{p.category || "—"}</td>
              <td>{p.skus?.length}</td>
              <td className="table-actions">
                <Button
                  variant="secondary"
                  aria-label="Chỉnh sửa sản phẩm"
                  onClick={() => setEdit(p.id)}
                >
                  Sửa
                </Button>
              </td>
            </tr>
          ))}
        </Table>
      )}
      {q.data?.total === 0 && (
        <Empty>
          {keyword ? "Không tìm thấy sản phẩm" : "Chưa có sản phẩm"}
        </Empty>
      )}
      <ListPagination
        page={page}
        pageSize={pageSize}
        total={q.data?.total}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        pending={q.isPending || q.isPlaceholderData}
      />
      {edit === "new" ? (
        <Form close={() => setEdit("")} />
      ) : (
        edit && <Edit id={edit} close={() => setEdit("")} />
      )}
    </>
  );
}
