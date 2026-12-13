# 配置说明
|属性|类型|说明|
|--|--|--|
|[addable](#33-addable-属性)|bool|是否启用默认新建功能，默认true|
|[api](#21-api-属性)|string|服务端api地址|
|[convertor](#24-convertor-属性)|function|加载数据时对内容的转换|
|[default-sort](#26-default-sort-属性)|string|首次加载时的默认排序字段，格式同 sort 参数|
|[defination](#11-defination-属性)|object|内容描述|
|[deletable](#35-deletable-属性)|bool|是否启用默认删除功能，默认true|
|[editable](#34-editable-属性)|bool|是否启用默认编辑功能，默认true|
|[error](#25-error-属性)|function|增删改api返回错误时的处理|
|[fixed](#36-fixed-属性)|bool|是否固定列，默认false|
|[pageable](#31-pageable-属性)|bool|是否启用默认分页功能，默认true|
|[pk](#22-pk-属性)|string|增删改时作为标识的属性名，默认为"id"|
|[query](#23-query-属性)|string|固定查询条件|
|[row-class](#52-row-class-属性)|function|数据行自定义动态样式|
|[row-expanding-template](#53-row-expanding-template-属性)|template|数据行展开内容|
|[row-operation-template](#44-row-operation-template-属性)|template|数据行右侧自定义图标按钮|
|[selectable](#32-selectable-属性)|"single"\|"multiple"\|false|表格行的选择形式，默认"multiple"|
|[toolbar-buttons-template](#41-toolbar-buttons-template-属性)|template|顶端工具栏左侧自定义文本按钮|
|[toolbar-icons-template](#42-toolbar-icons-template-属性)|template|顶端工具栏右侧自定义图标按钮|
|[toolbar-selection-template](#43-toolbar-selection-template-属性)|template|顶端工具栏选中状态下右侧自定义图标按钮|
|[toolbar-template](#51-toolbar-template-属性)|template|顶端工具栏左侧自定义内容，将覆盖文本按钮|
## 1.核心配置
### 1.1 defination 属性
描述字段信息，包括显示、编辑、查询等样式。定义如下：
```
[
  {
    id: string,
    header?: string,
    template?: TemplateRef<any>,
    style?: any,
    sortable?: boolean,
    sticky?: 'start' | 'end',
    display?: boolean,
    filter?: {
      field: 'text' | 'number' | 'select' | 'multi-select' | 'date' | 'date-range' | 'datetime' | 'datetime-range',
      order?: number,
      template?: TemplateRef<any>,
      range?: any[],
      convertor?: (val: any) => string,
      default?: any
    },
    editor?: {
      field: 'text' | 'number' | 'select' | 'multi-select' | 'date' | 'datetime',
      order?: number,
      template?: TemplateRef<any>,
      range?: any[],
      convertor?: (val: any, io: 'r' | 'w') => any,
      validator?: ValidatorFn[],
      required?: boolean,
      default?: any
    }
  }
]
```
表格按照数组元素的顺序显示。各元素内属性详解如下：
|属性|类型|说明|
|--|--|--|
|[id](#111-id-属性)|string|字段名|
|[header](#112-header-属性)|string|表头、编辑框、查询框等显示名|
|[template](#113-template-属性)|template|该字段在表格中的自定义显示模板|
|[style](#114-style-属性)|object|自定义css样式|
|[sortable](#115-sortable-属性)|bool|该字段是否可通过点击表头排序，默认true|
|[sticky](#116-sticky-属性)|"start"\|"end"|固定列模式|
|[display](#117-display-属性)|bool\|null|列是否显示，默认为true；设置为null时将永不显示|
|[tag](#1110-tag-属性)|object|字段值到标签颜色的映射，有值的列渲染为 nz-tag|
|filter|object|查询框配置|
|[filter.field](#1181-field-属性)|"text"\|"number"\|"select"\|"multi-select"\|"date"\|"date-range"\|"datetime"\|"datetime-range"|查询框形式|
|[filter.order](#1182-order-属性)|int|查询框显示顺序（从小到大）|
|[filter.template](#1183-template-属性)|template|自定义查询框模板|
|[filter.range](#1184-range-属性)|array|查询框取值范围|
|[filter.convertor](#1185-convertor-属性)|function|查询内容转换函数|
|[filter.default](#1186-default-属性)|any|默认值|
|editor|object|编辑框配置|
|[editor.field](#1191-field-属性)|"text"\|"number"\|"select"\|"multi-select"\|"date"\|"datetime"|编辑框形式|
|[editor.order](#1192-order-属性)|int|编辑框显示顺序（从小到大）|
|[editor.template](#1193-template-属性)|template|自定义编辑框模板|
|[editor.range](#1194-range-属性)|array|编辑框取值范围|
|[editor.convertor](#1195-convertor-属性)|function|编辑内容转换函数|
|[editor.validator](#1196-validator-属性)|array|编辑内容验证|
|[editor.required](#1197-required-属性)|bool|是否必填，默认false|
|[editor.default](#1198-default-属性)|any|默认值|
#### 1.1.1 id 属性
用于指示显示的字段。必须配置且必须与后端返回的数据结构相对应。
#### 1.1.2 header 属性
显示在表头的内容。可以配置为具体文本，也可以配置为i18n的资源路径。如果同时配置了未自定义template的编辑或查询，则编辑框和查询框也将显示为这个标题。如果header属性设置为空，则这列不可隐藏或调整位置。
#### 1.1.3 template 属性
表格默认以常规文本形式显示内容，如果需要以特殊形式显示（如图标、带颜色的文字等），则可以通过template属性设置。例如时间以“yyyy-MM-dd HH:mm:ss”的格式显示：
```html
<ng-template #$time let-row>{{ row.time | date:'yyyy-MM-dd HH:mm:ss' }}<ng-template>
```
```ts
@ViewChild("$time")
timeTemplate: TemplateRef<any>

[
  {
    id: "time",
    template: this.timeTemplate
  }
]
```
#### 1.1.4 style 属性
如果希望字段在表格中显示为仅通过css就能实现的样式，可以不配置template，而采用style属性简单的实现。例如显示为红色粗体：
```ts
[
  {
    id: "col",
    style: { color: "red", fontWeight: "bold" }
  }
]
```
#### 1.1.5 sortable 属性
指示字段是否可通过点击表头排序。排序操作将携带字段名重新访问后端api。
#### 1.1.6 sticky 属性
当表格内容过宽时，会出现横向滚动条。如果希望横向滚动时，列始终固定在最左侧或最右侧时，可以通过设置sortable属性实现。效果参考css的position:sticky。
#### 1.1.7 display 属性
将display属性设置为bool值时，可以指定这列默认是否显示，并且可以通过右上角个性化按钮调整。如果设置为null，则表格和个性化按钮中都不会出现这列。将display设置为null的情况一般配合filter或editor使用，用来实现这列仅用于查询或编辑，但不呈现。
#### 1.1.8 filter 属性
##### 1.1.8.1 field 属性
设置查询框类型，包括：
* text：文本框
* number：数字框
* select：下拉框
* multi-select：多选下拉框
* date：日期选择框
* date-range：日期范围选择框
* datetime：时间（精确到分钟）选择框
* datetime-range：时间（精确到分钟）范围选择框

如果以上形式不足以满足需求，则可以通过[template](#1183-template-属性)自定义实现。
##### 1.1.8.2 order 属性
默认情况下，查询面板将按照defination数组元素的顺序渲染查询框。如果希望自定义顺序，可以通过order属性进行干预。如果设置了order，则面板会按照order从小到大的顺序排列渲染。
##### 1.1.8.3 template 属性
可以通过设置template自定义查询框的形式，例如设置一个多行文本框：
```html
<ng-template #$txt let-form>
  <mat-form-field [formGroup]="form">
    <mat-label>多行文本框</mat-label>
    <textarea matInput formControlName="col"></textarea>
  </mat-form-field>
</ng-template>
```
```ts
@ViewChild("$txt")
txtTemplate: TemplateRef<any>

[
  {
    id: "col",
    filter: {
      field: "text",
      template: this.txtTemplate
    }
  }
]
```
需要注意form的引用传递。
##### 1.1.8.4 range 属性
用于对查询框附加一些限定。针对不同的field，有不同的意义：
* number：数值范围 `[最小值, 最大值]`
* select：下拉项 `[{id: 键1, name: 值1}, {id: 键2, name: 值2}...]`
* multi-select：下拉项 `[{id: 键1, name: 值1}, {id: 键2, name: 值2}...]`
##### 1.1.8.5 convertor 属性
如果需要对查询框的输入值进行转换后再传给后端api，可以使用convertor属性实现。例如需要对数字框的输入值加1：
```ts
[
  {
    id: "num",
    filter: {
      field: "number",
      convertor: (num: any) => num + 1 //当UI输入1时，会向后端服务传2
    }
  }
]
```
##### 1.1.8.6 default 属性
用于设置查询框的默认值。当重置查询条件时，会恢复到这个默认值。
#### 1.1.9 editor 属性
##### 1.1.9.1 field 属性
设置编辑框类型，包括：
* text：文本框
* number：数字框
* select：下拉框
* multi-select：多选下拉框
* date：日期选择框
* datetime：时间（精确到分钟）选择框

如果以上形式不足以满足需求，则可以通过[template](#1193-template-属性)自定义实现。
##### 1.1.9.2 order 属性
默认情况下，编辑面板将按照defination数组元素的顺序渲染编辑框。如果希望自定义顺序，可以通过order属性进行干预。如果设置了order，则面板会按照order从小到大的顺序排列渲染。
##### 1.1.9.3 template 属性
可以通过设置template自定义编辑框的形式，例如设置一个多行文本框：
```html
<ng-template #$txt let-form>
  <mat-form-field [formGroup]="form">
    <mat-label>多行文本框</mat-label>
    <textarea matInput formControlName="col"></textarea>
  </mat-form-field>
</ng-template>
```
```ts
@ViewChild("$txt")
txtTemplate: TemplateRef<any>

[
  {
    id: "col",
    editor: {
      field: "text",
      template: this.txtTemplate
    }
  }
]
```
需要注意form的引用传递。
##### 1.1.9.4 range 属性
用于对编辑框附加一些限定。针对不同的field，有不同的意义：
* number：数值范围 `[最小值, 最大值]`
* select：下拉项 `[{id: 键1, name: 值1}, {id: 键2, name: 值2}...]`
* multi-select：下拉项 `[{id: 键1, name: 值1}, {id: 键2, name: 值2}...]`
##### 1.1.9.5 convertor 属性
如果需要对编辑框加载的内容进行转换后呈现，或对输入值进行转换后再传给后端api，可以使用convertor属性实现。例如加载时需要对数字乘以24，编辑后需要除以24：
```ts
[
  {
    id: "num",
    editor: {
      field: "number",
      convertor: (num: any, io: "r"|"w") => io == "r" ? val * 24 : val / 24 // io参数为r表示读，w表示写
    }
  }
]
```
##### 1.1.9.6 validator 属性
对输入内容进行校验，例如要求文本长度不小于10：
```ts
[
  {
    id: "num",
    editor: {
      field: "number",
      validator: [Validators.minLength(10)]
    }
  }
]
```
详细参考Angular Reactive Forms相关知识。
##### 1.1.9.7 required 属性
表示必填项。是 `validator: [Validators.required]` 的简化写法。
##### 1.1.9.8 default 属性
用于设置编辑框的默认值。当新建记录时，会填充这个默认值。
#### 1.1.10 tag 属性
用于把字段值渲染成状态标签。未设置 template 时，模板会按 `tag[值]` 的颜色把该单元格渲染为 `nz-tag`：
```ts
[
  {
    id: "state",
    header: "routes.example.state",
    tag: {
      "0": "default",
      "1": "processing",
      "2": "success",
      "3": "warning",
      "4": "error"
    }
  }
]
```
值可以是 NG-ZORRO 预设状态色 `success` / `processing` / `default` / `warning` / `error`，也可以写颜色变量名；文字仍走原来的 `convertor` 或翻译结果。设置了 `template` 的列仍以模板优先。
## 2.数据源
### 2.1 api 属性
后端api路径，遵循Restful标准。例如用户api：
```html
<crud-template [api]="'users'">
</crud-template>
```
配合后端接口约定，查、增、改、删（批量）将分别对应以下URI：
* GET \api\users
* POST \api\users
* PUT \api\users\\{id}
* POST \api\users\batch

分页参数支持：
* GET \api\users?offset=x&limit=y

排序参数支持
* GET \api\users?sort=x（升序）
* GET \api\users?sort=~x（降序）
### 2.2 pk 属性
默认情况下，数据的编辑和删除将以id属性为标识（主键）。如果数据的标识是其他属性，则需要用pk指定。
### 2.3 query 属性
如果请求后端api时需要携带固定的条件，且该条件不受页内筛选条件的影响时，可以通过query属性设置。例如库存页，需要显示非空容器的库存：
```html
<crud-template [api]="'stocks'" [query]="'pallet=false'">
</crud-template>
```
### 2.4 convertor 属性
如果需要对后端api结果进行转换、或向结果中附加内容时，可以指定convertor函数。例如将结果中bool型的state转换为"Yes"/"No"字符串：
```html
<crud-template [convertor]="func">
</crud-template>
```
```ts
public func = (e: any) => {
  e.items.forEach((item: any) => {
    if (item.state) {
      item.state = 'Yes'
    }
    else {
      item.state = 'No'
    }
  });
  return e;
}
```
### 2.5 error 属性
当后端api返回错误时（一般发生在写数据时），如果需要对特定的错误做特殊处理，可以指定error函数。例如返回444错误时，做特殊提示：
```html
<crud-template [error]="func">
</crud-template>
```
```ts
public error = (e: any) => {
  if (e.status == 444) {
    this._toastService.show('错误444');
    return false;
  }
}
```
函数需要返回一个bool值。当在编辑窗口提交数据时，如果为true，则保持窗口，为false，则关闭窗口。
### 2.6 default-sort 属性
用于指定列表首次加载时的默认排序字段。升序直接填写字段名，降序在字段名前加 `~`，例如：
```html
<crud-template [api]="'instructions'" [default-sort]="'id'">
</crud-template>
```
## 3.基本元素
### 3.1 pageable 属性
默认在底部显示分页相关元素。如果不需要分页功能，可以将pageable属性设置为false。
### 3.2 selectable 属性
设置表格中数据行的选择方式：
* "single"：单选，只能选中一行。表头没有全选框
* "multiple"：多选，默认形式
* false：不能选择
### 3.3 addable 属性
默认在顶部左侧显示新建按钮，按照defination组织编辑面板。如果不需要此功能，可以将addable属性设置为false。
### 3.4 editable 属性
默认在数据行右侧显示编辑按钮，按照defination组织编辑面板。如果不需要此功能，可以将editable属性设置为false。
### 3.5 deletable 属性
默认情况下当数据行被选中时，顶部工具栏提示有行被选中，并有删除按钮。如果不需要此功能，可以将deletable属性设置为false。
### 3.6 fixed 属性
默认在顶部右侧显示个性化按钮，可以调整列的顺序或设置列的可见性。如果不需要此功能，可以将fixed属性设置为true。
## 4.自定义元素
### 4.1 toolbar-buttons-template 属性
默认情况下，顶部工具栏左侧有新建、重新加载两个按钮。如果需要添加其他按钮，可以通过toolbar-buttons-template属性指定模板，模板内容会渲染在新建和重新加载两个按钮之间：
```html
<crud-template [toolbar-buttons-template]="$btn">
</crud-template>

<ng-template #$btn>
  <button mat-button color="primary">自定义1</button>
  <button mat-button color="primary">自定义2</button>
</ng-template>
```
![效果图](data:image/png;base64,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)
### 4.2 toolbar-icons-template 属性
默认情况下，顶部工具栏右侧有个性化、筛选两个按钮。如果需要添加其他按钮，可以通过toolbar-icons-template属性指定模板，模板内容会渲染在它们左侧：
```html
<crud-template [toolbar-icons-template]="$btn">
</crud-template>

<ng-template #$btn>
  <button mat-icon-button matTooltip="自定义1">
    <mat-icon>settings</mat-icon>
  </button>
  <button mat-icon-button matTooltip="自定义2">
    <mat-icon>settings</mat-icon>
  </button>
</ng-template>
```
![效果图](data:image/png;base64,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)
### 4.3 toolbar-selection-template 属性
默认情况下，当有数据行被选中时，顶部工具栏变色并提示“n条记录被选中”并带有删除按钮。如果希望添加其他按钮实现对选中行的操作，可以通过toolbar-selection-template属性指定模板：
```html
<crud-template [toolbar-selection-template]="$btn">
</crud-template>

<ng-template #$btn>
  <button mat-icon-button matTooltip="自定义1">
    <mat-icon>settings</mat-icon>
  </button>
  <button mat-icon-button matTooltip="自定义2">
    <mat-icon>settings</mat-icon>
  </button>
</ng-template>
```
![效果图](data:image/png;base64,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)
### 4.4 row-operation-template 属性
默认情况下，每行数据右侧有一个编辑按钮。如果希望添加其他按钮，可以通过toolbar-operation-template属性指定模板：
```html
<crud-template [toolbar-operation-template]="$btn">
</crud-template>

<ng-template #$btn>
  <button mat-icon-button matTooltip="自定义1">
    <mat-icon>settings</mat-icon>
  </button>
  <button mat-icon-button matTooltip="自定义2">
    <mat-icon>settings</mat-icon>
  </button>
</ng-template>
```
![效果图](data:image/png;base64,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)
## 5.扩展元素
### 5.1 toolbar-template 属性
用于自定义内容完全覆盖顶部工具栏：
```html
<crud-template [toolbar-template]="$txt">
</crud-template>

<ng-template #$txt>
  <span>我是自定义内容</span>
</ng-template>
```
### 5.2 row-class 属性
用于按照数据条件将不同行设置为不同样式。例如背景色：
```html
<crud-template [row-class]="background">
</crud-template>
```
```ts
public background = (row: any) => {
  if (row.id % 2)
    return 'app-background-primary-lighter';
  }
  else {
    return 'app-background-accent-lighter';
  }
}
```
### 5.3 row-expanding-template 属性
如果通过row-expanding-template指定模板，则每个数据行之后将新增一个新的扩展行用于渲染模板内容。可以实现例如点击行时行下方显示/隐藏详细信息等功能。
```html
<crud-template [row-expanding-template]="$detail">
</crud-template>

<ng-template #$detail>
  <span>关于这一行数据的附加信息</span>
</ng-template>
```
